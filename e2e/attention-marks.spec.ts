// カードのアテンションの印とタブのバッジ(T57a。FR-045)。
//
// 印を付ける・消す規則(見ていないタブの BEL・OSC 9・OSC 777 で付け、表示すると消す)は Rust が持つ
// (crates/arin-core/src/terminal/attention.rs)。偽の Rust 側は写しを送り返さないので、Rust が返す写しをテストで作って流し、
// 画面がカードとタブに印を出し入れすることだけを見る。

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

const ATTENTION_NAME = "新しい通知があります";

async function open(page: Page, snapshot: AppSnapshot): Promise<void> {
  await installTauriMock(page, { get_app_snapshot: { ok: snapshot } });
  await page.goto("/");
  await expect
    .poll(async () => (await readRecordedCalls(page)).map((call) => call.command))
    .toContain("notify_app_ready");
  await expect(page.getByTestId("terminal-host").first().locator(".xterm-screen")).toBeVisible();
}

/** 指定のターミナルの attention を真にし、ほかを偽にした写し。 */
function withAttention(snapshot: AppSnapshot, ids: readonly string[]): AppSnapshot {
  const marked = new Set(ids);
  return { ...snapshot, terminals: snapshot.terminals.map((t) => ({ ...t, attention: marked.has(t.id) })) };
}

/** 選択中のプロジェクトと、そのプロジェクトの表示中のタブを替えた写し。 */
function showing(snapshot: AppSnapshot, projectId: string, terminalId: string): AppSnapshot {
  return {
    ...snapshot,
    selectedProjectId: projectId,
    projects: snapshot.projects.map((p) => (p.id === projectId ? { ...p, activeTerminalId: terminalId } : p)),
    display: { ...snapshot.display, focusedTerminalId: terminalId },
  };
}

const card = (page: Page, name: string) => page.getByTestId("project-card").filter({ hasText: name });
const tab = (page: Page, id: string) => page.locator(`[data-testid="tab-item"][data-reorder-id="${id}"]`);

function shotPath(name: string): string {
  const configFile = test.info().config.configFile;
  if (configFile === undefined) throw new Error("Playwright の設定ファイルの場所が分からない");
  return `${configFile.slice(0, configFile.lastIndexOf("/"))}/testreport/e2e/m6/${name}.png`;
}

test.afterEach(async ({ page }) => {
  const reported = await readCallArgs(page, "report_frontend_error");
  expect(reported.map((r) => r.message), "画面の失敗が Rust へ報告された").toEqual([]);
});

test.describe("カードの印とタブのバッジ(T57a)", () => {
  test("ほかのプロジェクトを表示中に印が付くと_カードに印が出て_選ぶとタブにバッジが出る", async ({ page }) => {
    const base = projectsSnapshot([APP, LOG]);
    await open(page, showing(base, LOG.id, "p-log-t1"));
    await expect(page.getByTestId("card-attention")).toHaveCount(0);

    // ribbitlog を表示中に app のターミナル 2 で契機があった。
    await emitEvent(page, "app-snapshot", withAttention(showing(base, LOG.id, "p-log-t1"), ["p-app-t2"]));
    await expect(card(page, "app").getByTestId("card-attention")).toBeVisible();
    await expect(card(page, "ribbitlog").getByTestId("card-attention")).toHaveCount(0);
    // 色だけに頼らない: 読み上げの名前がある。
    await expect(card(page, "app").getByRole("img", { name: ATTENTION_NAME })).toBeVisible();

    // app を選ぶ(表示中はターミナル 1。ターミナル 2 はまだ見ていないので印は残る)。
    await emitEvent(page, "app-snapshot", withAttention(showing(base, APP.id, "p-app-t1"), ["p-app-t2"]));
    await expect(card(page, "app").getByTestId("card-attention")).toBeVisible();
    await expect(tab(page, "p-app-t2").getByTestId("tab-attention")).toBeVisible();
    await expect(tab(page, "p-app-t2").getByRole("img", { name: ATTENTION_NAME })).toBeVisible();
    await expect(tab(page, "p-app-t1").getByTestId("tab-attention")).toHaveCount(0);
    // 印は名前の後ろ。
    const label = await tab(page, "p-app-t2").locator(".tab-bar__label").boundingBox();
    const mark = await tab(page, "p-app-t2").getByTestId("tab-attention").boundingBox();
    expect(label).not.toBeNull();
    expect(mark).not.toBeNull();
    expect(mark?.x ?? 0).toBeGreaterThanOrEqual((label?.x ?? 0) + (label?.width ?? 0) - 1);

    // ターミナル 2 を表示した(Rust が印を消した写し)。両方消える。
    await emitEvent(page, "app-snapshot", withAttention(showing(base, APP.id, "p-app-t2"), []));
    await expect(page.getByTestId("card-attention")).toHaveCount(0);
    await expect(page.getByTestId("tab-attention")).toHaveCount(0);
  });

  test("ほかのプロジェクトを選んで印の無い写しが届くと_カードの印が消える", async ({ page }) => {
    const base = projectsSnapshot([APP, LOG]);
    await open(page, withAttention(showing(base, LOG.id, "p-log-t1"), ["p-app-t1"]));
    await expect(card(page, "app").getByTestId("card-attention")).toBeVisible();
    await emitEvent(page, "app-snapshot", withAttention(showing(base, APP.id, "p-app-t1"), []));
    await expect(page.getByTestId("card-attention")).toHaveCount(0);
    await expect(page.getByTestId("tab-attention")).toHaveCount(0);
  });
});

test.describe("画像(ライト・ダーク)", () => {
  for (const colorScheme of ["light", "dark"] as const) {
    test(`カードの印とタブのバッジの画像を撮る_${colorScheme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
      const base = projectsSnapshot([APP, LOG, { id: "p-web", name: "web", color: "purple" }]);
      await open(page, withAttention(showing(base, APP.id, "p-app-t1"), ["p-app-t2", "p-web-t1"]));
      await expect(card(page, "web").getByTestId("card-attention")).toBeVisible();
      await expect(tab(page, "p-app-t2").getByTestId("tab-attention")).toBeVisible();
      await page.screenshot({ path: shotPath(`attention-${colorScheme}`) });
    });
  }
});
