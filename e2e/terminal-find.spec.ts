// ターミナルのスクロールバックの検索(T61a。FR-047)。
//
// xterm.js の実物(@xterm/addon-search)を Vite の画面で動かし、偽の Rust 側(fixtures/tauriMock.ts)の出力のチャネルで
// 文字を流してから探す。どのテストもキーボードだけで進める(入力欄へのフォーカスは focus())。
// エディタの上の ⌘F が CodeMirror の検索に渡ることは e2e/m48-scenario.spec.ts が確かめる。

import { expect, type Page, test } from "@playwright/test";

import type { AppSnapshot } from "../src/ipc/generated/AppSnapshot";
import {
  installTauriMock,
  type OutputChunk,
  parseChannelId,
  projectSnapshot,
  projectsSnapshot,
  readCallArgs,
  readRecordedCalls,
  type SampleProject,
  sampleTerminal,
  sendChannelBytes,
  emitEvent,
  withTileDisplay,
} from "./fixtures/tauriMock";

const TERMINAL_ID = "t-e2e-1";
const OUTPUT = ["build ok\r\n", "error: one\r\n", "warn\r\n", "error: two\r\n", "error: three\r\n", "$ "];

async function openApp(page: Page, snapshot: AppSnapshot, terminals: number): Promise<void> {
  await installTauriMock(page, { get_app_snapshot: { ok: snapshot } });
  await page.goto("/");
  await expect
    .poll(async () => (await readRecordedCalls(page)).map((call) => call.command))
    .toContain("notify_app_ready");
  await expect.poll(async () => (await readCallArgs(page, "connect_terminal")).length).toBe(terminals);
}

async function channelOf(page: Page, terminalId: string): Promise<number> {
  const connect = (await readCallArgs(page, "connect_terminal")).find((c) => c.terminalId === terminalId);
  if (connect === undefined) throw new Error(`${terminalId} の connect_terminal が届いていない`);
  return parseChannelId(connect.onOutput);
}

async function ackedBytes(page: Page): Promise<number> {
  return (await readCallArgs(page, "ack_terminal_output")).reduce((sum, ack) => sum + ack.bytes, 0);
}

async function sendAndWait(page: Page, channelId: number, chunks: readonly OutputChunk[]): Promise<void> {
  const before = await ackedBytes(page);
  const sent = await sendChannelBytes(page, channelId, chunks);
  await expect.poll(() => ackedBytes(page)).toBe(before + sent);
}

const findBar = (page: Page) => page.getByTestId("terminal-find");
const findInput = (page: Page) => page.getByTestId("terminal-find-input");
const findCount = (page: Page) => page.getByTestId("terminal-find-count");

function shotPath(name: string): string {
  const configFile = test.info().config.configFile;
  if (configFile === undefined) throw new Error("Playwright の設定ファイルの場所が分からない");
  return `${configFile.slice(0, configFile.lastIndexOf("/"))}/testreport/e2e/m6/${name}.png`;
}

/** タブ表示のターミナル 1 枚を開き、出力を流して、ターミナルにフォーカスを置く。 */
async function openWithOutput(page: Page): Promise<void> {
  await openApp(page, projectSnapshot([sampleTerminal(TERMINAL_ID, { kind: "running" })]), 1);
  await sendAndWait(page, await channelOf(page, TERMINAL_ID), OUTPUT);
  await page.locator(".xterm-helper-textarea").focus();
}

test.afterEach(async ({ page }) => {
  const reported = await readCallArgs(page, "report_frontend_error");
  expect(reported.map((r) => r.message), "画面の失敗が Rust へ報告された").toEqual([]);
});

test("⌘F で帯が開き_打つと一致の数を出し_Enter で次へ_⇧Enter で前へ_Esc で閉じてターミナルに戻る", async ({ page }) => {
  await openWithOutput(page);
  await expect(findBar(page)).toHaveCount(0);

  await page.keyboard.press("Meta+f");
  await expect(findBar(page)).toBeVisible();
  await expect(findInput(page)).toBeFocused();
  // ⌘F は xterm.js に渡らない(PTY へ何も送らない)
  expect(await readCallArgs(page, "write_terminal")).toEqual([]);

  await page.keyboard.type("error");
  await expect(findCount(page)).toHaveText("1 / 3");
  await page.keyboard.press("Enter");
  await expect(findCount(page)).toHaveText("2 / 3");
  await page.keyboard.press("Enter");
  await expect(findCount(page)).toHaveText("3 / 3");
  await page.keyboard.press("Shift+Enter");
  await expect(findCount(page)).toHaveText("2 / 3");
  // 一致が強調される(addon の飾り。0.16.0 は今の一致にも同じ印を付ける)
  await expect.poll(() => page.locator(".xterm-find-result-decoration").count()).toBeGreaterThanOrEqual(3);

  await page.keyboard.press("Escape");
  await expect(findBar(page)).toHaveCount(0);
  await expect(page.locator(".xterm-helper-textarea")).toBeFocused();
  await expect(page.locator(".xterm-find-result-decoration")).toHaveCount(0);
  // 帯で打った文字はターミナルへ送らない
  expect(await readCallArgs(page, "write_terminal")).toEqual([]);
});

test("一致が無ければ見つかりません_開いたまま ⌘F を押すと入力欄へ戻って全体を選ぶ", async ({ page }) => {
  await openWithOutput(page);
  await page.keyboard.press("Meta+f");
  await page.keyboard.type("nothing-here");
  await expect(findCount(page)).toHaveText("見つかりません");

  // ターミナルへ戻ってからもう一度 ⌘F: 同じ帯のまま、入力欄の語が選ばれる
  await page.locator(".xterm-helper-textarea").focus();
  await page.keyboard.press("Meta+f");
  await expect(findBar(page)).toHaveCount(1);
  await expect(findInput(page)).toBeFocused();
  await page.keyboard.type("warn");
  await expect(findInput(page)).toHaveValue("warn");
  await expect(findCount(page)).toHaveText("1 / 1");
});

test("帯を開いたままタブを替えると帯が消え_前のターミナルの強調も消える", async ({ page }) => {
  const second = "t-e2e-2";
  const terminals = [sampleTerminal(TERMINAL_ID, { kind: "running" }), sampleTerminal(second, { kind: "running" })];
  const snapshot = projectSnapshot(terminals);
  await installTauriMock(page, { get_app_snapshot: { ok: snapshot } });
  await page.goto("/");
  await expect.poll(async () => (await readCallArgs(page, "connect_terminal")).length).toBeGreaterThanOrEqual(1);
  await sendAndWait(page, await channelOf(page, TERMINAL_ID), OUTPUT);
  await page.locator(".xterm-helper-textarea").focus();

  await page.keyboard.press("Meta+f");
  await page.keyboard.type("error");
  await expect(findCount(page)).toHaveText("1 / 3");
  await expect.poll(() => page.locator(".xterm-find-result-decoration").count()).toBeGreaterThanOrEqual(3);

  // 2 枚目のタブへ替える(帯は消える)
  const project = snapshot.projects[0];
  if (project === undefined) throw new Error("プロジェクトが無い");
  await emitEvent(page, "app-snapshot", { ...snapshot, projects: [{ ...project, activeTerminalId: second }] });
  await expect(findBar(page)).toHaveCount(0);

  // 1 枚目に戻ると、強調は残っていない
  await emitEvent(page, "app-snapshot", snapshot);
  await expect(page.locator(".xterm-rows > div").nth(1)).toHaveText("error: one");
  await expect(findBar(page)).toHaveCount(0);
  await page.waitForTimeout(200);
  await expect(page.locator(".xterm-find-result-decoration")).toHaveCount(0);
});

test("タイル表示ではフォーカスのあるタイルにだけ帯が開き_そのタイルの中を探す", async ({ page }) => {
  const A: SampleProject = { id: "p-a", name: "alpha" };
  const B: SampleProject = { id: "p-b", name: "beta" };
  await openApp(page, withTileDisplay(projectsSnapshot([A, B])), 2);
  await sendAndWait(page, await channelOf(page, "p-a-t1"), ["alpha only\r\n"]);
  await sendAndWait(page, await channelOf(page, "p-b-t1"), ["beta error\r\n", "beta error again\r\n"]);

  const tileB = page.locator('[data-tile-id="p-b-t1"]');
  await tileB.locator(".xterm-helper-textarea").focus();
  await page.keyboard.press("Meta+f");
  await expect(tileB.getByTestId("terminal-find")).toBeVisible();
  await expect(page.locator('[data-tile-id="p-a-t1"]').getByTestId("terminal-find")).toHaveCount(0);
  await page.keyboard.type("error");
  await expect(tileB.getByTestId("terminal-find-count")).toHaveText("1 / 2");

  await page.keyboard.press("Escape");
  await expect(tileB.locator(".xterm-helper-textarea")).toBeFocused();
});

for (const colorScheme of ["light", "dark"] as const) {
  test(`検索の帯の画像を撮る_${colorScheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await openWithOutput(page);
    await page.keyboard.press("Meta+f");
    await page.keyboard.type("error");
    await expect(findCount(page)).toHaveText("1 / 3");
    await page.screenshot({ path: shotPath(`terminal-find-${colorScheme}`) });
  });
}
