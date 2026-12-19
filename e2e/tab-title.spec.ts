// タブ名(FR-046): 前面のプロセス名(T57c)と、手で付ける名前(T57d)。
//
// 前面のプロセス名は Rust の見回りが調べて写しの processName に載せる(src-tauri/src/status_patrol.rs)。
// 偽の Rust 側は写しを送り返さないので、Rust が返す写しをテストで作って流し、タブとタイルの名前が替わることだけを見る。
// 手で付ける名前は rename_terminal の呼び出しを見て、Rust が返す写し(label・customLabel)を流す。
// ダブルクリックの 1 件だけマウスを使う(ほかは focus() と Shift+F10 とキーボード)。

import { expect, type Page, test } from "@playwright/test";

import type { AppSnapshot } from "../src/ipc/generated/AppSnapshot";
import {
  emitEvent,
  installTauriMock,
  projectsSnapshot,
  readCallArgs,
  readRecordedCalls,
  type SampleProject,
  withTileDisplay,
} from "./fixtures/tauriMock";

const APP: SampleProject = { id: "p-app", name: "app", color: "green", tabs: ["ターミナル 1", "ターミナル 2"] };

async function open(page: Page, snapshot: AppSnapshot): Promise<void> {
  await installTauriMock(page, { get_app_snapshot: { ok: snapshot } });
  await page.goto("/");
  await expect
    .poll(async () => (await readRecordedCalls(page)).map((call) => call.command))
    .toContain("notify_app_ready");
  await expect(page.getByTestId("terminal-host").first().locator(".xterm-screen")).toBeVisible();
}

/** 指定のターミナルに手で付けた名前を入れた写し。 */
function withCustomLabels(snapshot: AppSnapshot, labels: Readonly<Record<string, string>>): AppSnapshot {
  return {
    ...snapshot,
    terminals: snapshot.terminals.map((t) =>
      t.id in labels ? { ...t, label: labels[t.id] ?? t.label, customLabel: true } : t,
    ),
  };
}

/** 指定のターミナルに前面のプロセス名を入れた写し(載せないものは null)。 */
function withProcessNames(snapshot: AppSnapshot, names: Readonly<Record<string, string>>): AppSnapshot {
  return {
    ...snapshot,
    terminals: snapshot.terminals.map((t) => ({ ...t, processName: names[t.id] ?? null, running: t.id in names })),
  };
}

const tabLabels = (page: Page) => page.locator(".tab-bar__label").allTextContents();
const tab = (page: Page, id: string) => page.locator(`[data-reorder-id="${id}"]`).getByRole("tab");
const nameInput = (page: Page) => page.getByTestId("tab-name-input");

function shotPath(name: string): string {
  const configFile = test.info().config.configFile;
  if (configFile === undefined) throw new Error("Playwright の設定ファイルの場所が分からない");
  return `${configFile.slice(0, configFile.lastIndexOf("/"))}/testreport/e2e/m6/${name}.png`;
}

/** タブにフォーカスし、Shift+F10 でメニューを開いて最後の「名前を変更…」を選ぶ(マウスを使わない)。 */
async function startRenameByKeyboard(page: Page, id: string): Promise<void> {
  await tab(page, id).focus();
  await page.keyboard.press("Shift+F10");
  const menu = page.getByRole("menu", { name: "タブ" });
  await expect(menu.getByRole("menuitem").last()).toHaveText("名前を変更…");
  await page.keyboard.press("End");
  await expect(menu.getByRole("menuitem", { name: "名前を変更…" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(nameInput(page)).toBeFocused();
}

test.afterEach(async ({ page }) => {
  const reported = await readCallArgs(page, "report_frontend_error");
  expect(reported.map((r) => r.message), "画面の失敗が Rust へ報告された").toEqual([]);
});

test.describe("前面のプロセス名(T57c)", () => {
  test("前面がシェル以外になるとタブ名がプロセス名になり_シェルに戻るとターミナル_N", async ({ page }) => {
    const base = projectsSnapshot([APP]);
    await open(page, base);
    await expect.poll(() => tabLabels(page)).toEqual(["ターミナル 1", "ターミナル 2"]);

    await emitEvent(page, "app-snapshot", withProcessNames(base, { "p-app-t2": "vim" }));
    await expect.poll(() => tabLabels(page)).toEqual(["ターミナル 1", "vim"]);
    await expect(page.getByRole("button", { name: "「vim」を閉じる" })).toHaveCount(1);

    await emitEvent(page, "app-snapshot", base);
    await expect.poll(() => tabLabels(page)).toEqual(["ターミナル 1", "ターミナル 2"]);
  });

  test("HTML の形の名前も文字のまま出す", async ({ page }) => {
    const base = projectsSnapshot([APP]);
    await open(page, base);
    await emitEvent(page, "app-snapshot", withProcessNames(base, { "p-app-t1": "<b>x</b>" }));
    await expect.poll(() => tabLabels(page)).toEqual(["<b>x</b>", "ターミナル 2"]);
    await expect(page.locator(".tab-bar__label b")).toHaveCount(0);
  });

  test("タイルの見出しもプロセス名になる", async ({ page }) => {
    const base = withTileDisplay(projectsSnapshot([APP]));
    await open(page, base);
    await expect.poll(() => page.getByTestId("tile-title").allTextContents()).toEqual([
      expect.stringContaining("app: ターミナル 1"),
      expect.stringContaining("app: ターミナル 2"),
    ]);

    await emitEvent(page, "app-snapshot", withProcessNames(base, { "p-app-t1": "node" }));
    await expect(page.getByTestId("tile-title").first()).toContainText("app: node");
  });
});

test.describe("タブ名を手で変える(T57d)", () => {
  test("メニューの「名前を変更…」で入力し_Return_で確定すると名前を送り_写しの名前がプロセス名より先に出る", async ({
    page,
  }) => {
    const base = withProcessNames(projectsSnapshot([APP]), { "p-app-t2": "vim" });
    await open(page, base);
    await expect.poll(() => tabLabels(page)).toEqual(["ターミナル 1", "vim"]);

    await startRenameByKeyboard(page, "p-app-t2");
    // 今の名前(プロセス名)を全体を選んで始める。
    await expect(nameInput(page)).toHaveValue("vim");
    expect(await nameInput(page).evaluate((el: HTMLInputElement) => [el.selectionStart, el.selectionEnd])).toEqual([0, 3]);
    await page.keyboard.type("ビルド");
    await page.keyboard.press("Enter");
    await expect.poll(() => readCallArgs(page, "rename_terminal")).toEqual([{ terminalId: "p-app-t2", name: "ビルド" }]);
    await expect(nameInput(page)).toHaveCount(0);
    await expect(tab(page, "p-app-t2")).toBeFocused();

    // Rust が返す写し: 手で付けた名前は前面のプロセス名より先。
    await emitEvent(page, "app-snapshot", withCustomLabels(base, { "p-app-t2": "ビルド" }));
    await expect.poll(() => tabLabels(page)).toEqual(["ターミナル 1", "ビルド"]);
  });

  test("空にして確定すると空の名前を送る(自動の名前に戻すのは_Rust)", async ({ page }) => {
    const base = withCustomLabels(projectsSnapshot([APP]), { "p-app-t1": "ビルド" });
    await open(page, base);
    await startRenameByKeyboard(page, "p-app-t1");
    await expect(nameInput(page)).toHaveValue("ビルド");
    await page.keyboard.press("Backspace");
    await page.keyboard.press("Enter");
    await expect.poll(() => readCallArgs(page, "rename_terminal")).toEqual([{ terminalId: "p-app-t1", name: "" }]);

    await emitEvent(page, "app-snapshot", projectsSnapshot([APP]));
    await expect.poll(() => tabLabels(page)).toEqual(["ターミナル 1", "ターミナル 2"]);
  });

  test("Esc_で取り消すと何も送らず_同じ名前のまま確定しても送らない", async ({ page }) => {
    await open(page, projectsSnapshot([APP]));
    await startRenameByKeyboard(page, "p-app-t1");
    await page.keyboard.type("x");
    await page.keyboard.press("Escape");
    await expect(nameInput(page)).toHaveCount(0);
    await expect(tab(page, "p-app-t1")).toBeFocused();

    await startRenameByKeyboard(page, "p-app-t1");
    await page.keyboard.press("Enter");
    await expect(nameInput(page)).toHaveCount(0);
    expect(await readCallArgs(page, "rename_terminal")).toEqual([]);
    await expect.poll(() => tabLabels(page)).toEqual(["ターミナル 1", "ターミナル 2"]);
  });

  test("プロセス名のまま確定しても送らず_入力中にプロセス名が替わっても自動の名前を手の名前にしない", async ({ page }) => {
    const base = projectsSnapshot([APP]);
    const vim = withProcessNames(base, { "p-app-t2": "vim" });
    await open(page, vim);
    await expect.poll(() => tabLabels(page)).toEqual(["ターミナル 1", "vim"]);

    // 開いたときのプロセス名のまま Return。
    await startRenameByKeyboard(page, "p-app-t2");
    await expect(nameInput(page)).toHaveValue("vim");
    await page.keyboard.press("Enter");
    await expect(nameInput(page)).toHaveCount(0);
    expect(await readCallArgs(page, "rename_terminal")).toEqual([]);

    // 入力欄を開いているあいだに vim が終わり、シェルに戻った(自動の名前は「ターミナル 2」になる)。
    await startRenameByKeyboard(page, "p-app-t2");
    await emitEvent(page, "app-snapshot", base);
    await expect(nameInput(page)).toHaveValue("vim");
    await page.keyboard.press("Enter");
    await expect(nameInput(page)).toHaveCount(0);
    expect(await readCallArgs(page, "rename_terminal")).toEqual([]);
    await expect.poll(() => tabLabels(page)).toEqual(["ターミナル 1", "ターミナル 2"]);
  });

  test("タブのダブルクリックで名前の入力欄が出る", async ({ page }) => {
    await open(page, projectsSnapshot([APP]));
    await tab(page, "p-app-t2").dblclick();
    await expect(nameInput(page)).toBeFocused();
    await expect(nameInput(page)).toHaveValue("ターミナル 2");
    await page.keyboard.press("Escape");
    expect(await readCallArgs(page, "rename_terminal")).toEqual([]);
    expect(await readCallArgs(page, "move_terminal_tab")).toEqual([]);
  });
});

test.describe("画像(ライト・ダーク)", () => {
  for (const colorScheme of ["light", "dark"] as const) {
    test(`タブ名の画像を撮る_${colorScheme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
      const app: SampleProject = { ...APP, tabs: ["ターミナル 1", "ターミナル 2", "ターミナル 3"] };
      const base = withCustomLabels(withProcessNames(projectsSnapshot([app]), { "p-app-t2": "vim", "p-app-t3": "node" }), {
        "p-app-t3": "サーバー",
      });
      await open(page, base);
      await expect.poll(() => tabLabels(page)).toEqual(["ターミナル 1", "vim", "サーバー"]);
      await page.screenshot({ path: shotPath(`tab-title-${colorScheme}`) });

      await startRenameByKeyboard(page, "p-app-t2");
      await page.screenshot({ path: shotPath(`tab-rename-${colorScheme}`) });
      await page.keyboard.press("Escape");
    });
  }
});
