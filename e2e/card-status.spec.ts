// カードの状態の表示: 実行中の印(T57b。FR-012)とブランチ名(T57e。FR-011)。
//
// 前面を調べる規則(1 秒ごとの見回り、シェル以外が前面なら実行中)と `.git/HEAD` の解釈は Rust が持つ
// (src-tauri/src/status_patrol.rs、crates/arin-core/src/git/)。
// 偽の Rust 側は写しを送り返さないので、Rust が返す写しをテストで作って流し、画面がカードに印を出し入れすることだけを見る。
// マウスを使わない(写しを流して表示を見るだけ)。

import { expect, type Page, test } from "@playwright/test";

import type { AppSnapshot } from "../src/ipc/generated/AppSnapshot";
import {
  emitEvent,
  installTauriMock,
  projectsSnapshot,
  readCallArgs,
  readRecordedCalls,
  type SampleProject,
} from "./fixtures/tauriMock";

const APP: SampleProject = { id: "p-app", name: "app", color: "green", tabs: ["ターミナル 1", "ターミナル 2"] };
const LOG: SampleProject = { id: "p-log", name: "ribbitlog", color: "orange" };
const WEB: SampleProject = { id: "p-web", name: "web", color: "purple" };

const RUNNING_NAME = "実行中";
const ATTENTION_NAME = "新しい通知があります";

async function open(page: Page, snapshot: AppSnapshot): Promise<void> {
  await installTauriMock(page, { get_app_snapshot: { ok: snapshot } });
  await page.goto("/");
  await expect
    .poll(async () => (await readRecordedCalls(page)).map((call) => call.command))
    .toContain("notify_app_ready");
  await expect(page.getByTestId("terminal-host").first().locator(".xterm-screen")).toBeVisible();
}

/** 指定のターミナルの running を真にし、ほかを偽にした写し。 */
function withRunning(snapshot: AppSnapshot, ids: readonly string[]): AppSnapshot {
  const marked = new Set(ids);
  return { ...snapshot, terminals: snapshot.terminals.map((t) => ({ ...t, running: marked.has(t.id) })) };
}

/** 指定のターミナルの attention を真にした写し。 */
function withAttention(snapshot: AppSnapshot, ids: readonly string[]): AppSnapshot {
  const marked = new Set(ids);
  return { ...snapshot, terminals: snapshot.terminals.map((t) => ({ ...t, attention: marked.has(t.id) })) };
}

/** プロジェクトの ID ごとのブランチ名を入れた写し(載せないものは null)。 */
function withBranches(snapshot: AppSnapshot, branches: Readonly<Record<string, string>>): AppSnapshot {
  return { ...snapshot, projects: snapshot.projects.map((p) => ({ ...p, branch: branches[p.id] ?? null })) };
}

const card = (page: Page, name: string) => page.getByTestId("project-card").filter({ hasText: name });

function shotPath(name: string): string {
  const configFile = test.info().config.configFile;
  if (configFile === undefined) throw new Error("Playwright の設定ファイルの場所が分からない");
  return `${configFile.slice(0, configFile.lastIndexOf("/"))}/testreport/e2e/m6/${name}.png`;
}

test.afterEach(async ({ page }) => {
  const reported = await readCallArgs(page, "report_frontend_error");
  expect(reported.map((r) => r.message), "画面の失敗が Rust へ報告された").toEqual([]);
});

test.describe("実行中の印(T57b)", () => {
  test("どれかのタブが実行中になるとカードに印が出て_シェルに戻ると消える", async ({ page }) => {
    const base = projectsSnapshot([APP, LOG]);
    await open(page, base);
    await expect(page.getByTestId("card-running")).toHaveCount(0);

    // app のターミナル 2 で `sleep 10` が前面になった(見回りが写しを送った)。
    await emitEvent(page, "app-snapshot", withRunning(base, ["p-app-t2"]));
    await expect(card(page, "app").getByTestId("card-running")).toBeVisible();
    await expect(card(page, "ribbitlog").getByTestId("card-running")).toHaveCount(0);
    // 色だけに頼らない: 読み上げの名前がある。アテンションの印とは別の名前。
    await expect(card(page, "app").getByRole("img", { name: RUNNING_NAME })).toBeVisible();
    await expect(card(page, "app").getByRole("img", { name: ATTENTION_NAME })).toHaveCount(0);

    // シェルに戻った。
    await emitEvent(page, "app-snapshot", withRunning(base, []));
    await expect(page.getByTestId("card-running")).toHaveCount(0);
  });

  test("実行中とアテンションが両方あるときは_実行中の印がアテンションの前に並ぶ", async ({ page }) => {
    const base = projectsSnapshot([APP, LOG]);
    await open(page, withAttention(withRunning(base, ["p-log-t1"]), ["p-log-t1"]));
    const running = await card(page, "ribbitlog").getByTestId("card-running").boundingBox();
    const attention = await card(page, "ribbitlog").getByTestId("card-attention").boundingBox();
    expect(running).not.toBeNull();
    expect(attention).not.toBeNull();
    expect(attention?.x ?? 0).toBeGreaterThan((running?.x ?? 0) + (running?.width ?? 0) - 1);
  });
});

test.describe("ブランチ名(T57e)", () => {
  test("git のプロジェクトだけにブランチ名が出て_写しで替わり_無くなると消える", async ({ page }) => {
    const base = projectsSnapshot([APP, LOG]);
    await open(page, withBranches(base, { [APP.id]: "main" }));
    await expect(card(page, "app").getByTestId("card-branch")).toHaveText("main");
    await expect(card(page, "ribbitlog").getByTestId("card-branch")).toHaveCount(0);

    // `git switch` のあと(見回りが写しを送った)
    await emitEvent(page, "app-snapshot", withBranches(base, { [APP.id]: "feat/m6-polish", [LOG.id]: "0123456" }));
    await expect(card(page, "app").getByTestId("card-branch")).toHaveText("feat/m6-polish");
    await expect(card(page, "ribbitlog").getByTestId("card-branch")).toHaveText("0123456");

    await emitEvent(page, "app-snapshot", withBranches(base, {}));
    await expect(page.getByTestId("card-branch")).toHaveCount(0);
  });

  test("ブランチ名はテキストとして出し_長い名前は省略記号で切って名前を残す", async ({ page }) => {
    const long = `feature/${"very-long-branch-name-".repeat(8)}end`;
    const base = projectsSnapshot([APP, LOG]);
    await open(page, withBranches(base, { [APP.id]: long, [LOG.id]: "<b>x</b>" }));
    await expect(card(page, "ribbitlog").getByTestId("card-branch")).toHaveText("<b>x</b>");
    await expect(card(page, "ribbitlog").locator("b")).toHaveCount(0);

    const branch = card(page, "app").getByTestId("card-branch");
    await expect(branch).toHaveAttribute("title", `ブランチ: ${long}`);
    const sizes = await branch.evaluate((el) => ({ scroll: el.scrollWidth, client: el.clientWidth }));
    expect(sizes.scroll).toBeGreaterThan(sizes.client);
    // 名前は切れずに残る
    const name = await card(page, "app").locator(".project-card__name").evaluate((el) => ({
      scroll: el.scrollWidth,
      client: el.clientWidth,
    }));
    expect(name.scroll).toBeLessThanOrEqual(name.client);
  });
});

test.describe("画像(ライト・ダーク)", () => {
  for (const colorScheme of ["light", "dark"] as const) {
    test(`カードの実行中の印の画像を撮る_${colorScheme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
      const base = projectsSnapshot([APP, LOG, WEB]);
      await open(page, withAttention(withRunning(base, ["p-app-t2", "p-log-t1"]), ["p-log-t1", "p-web-t1"]));
      await expect(card(page, "app").getByTestId("card-running")).toBeVisible();
      await expect(card(page, "web").getByTestId("card-attention")).toBeVisible();
      await page.screenshot({ path: shotPath(`running-${colorScheme}`) });
    });

    test(`カードのブランチ名の画像を撮る_${colorScheme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
      const base = projectsSnapshot([APP, LOG, WEB]);
      const snapshot = withBranches(withAttention(withRunning(base, ["p-app-t2"]), ["p-web-t1"]), {
        [APP.id]: "main",
        [LOG.id]: `feature/${"long-branch-name-".repeat(4)}end`,
      });
      await open(page, snapshot);
      await expect(card(page, "app").getByTestId("card-branch")).toBeVisible();
      await page.screenshot({ path: shotPath(`branch-${colorScheme}`) });
    });
  }
});
