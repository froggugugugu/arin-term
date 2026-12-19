// ターミナルの URL を ⌘クリックでブラウザで開く(T61b。ADR-025)。
//
// xterm.js の実物を Vite の画面で動かし、偽の Rust 側(fixtures/tauriMock.ts)を通す。ブラウザは開かない
// (open_url の呼び出しと、拒まれたときの知らせで確かめる)。どのテストもマウスでリンクの上に乗せるので、
// 手元の WebKit ではクリックの座標がずれて落ちうる(docs/development-patterns.md §6)。合否は CI で見る。

import { expect, type Page, test } from "@playwright/test";

import {
  installTauriMock,
  type OutputChunk,
  parseChannelId,
  projectSnapshot,
  readCallArgs,
  sampleTerminal,
  sendChannelBytes,
  setMockReply,
} from "./fixtures/tauriMock";

const TERMINAL_ID = "t-e2e-1";

async function openTerminal(page: Page): Promise<number> {
  const snapshot = projectSnapshot([sampleTerminal(TERMINAL_ID, { kind: "running" })]);
  await installTauriMock(page, { get_app_snapshot: { ok: snapshot } });
  await page.goto("/");
  await expect(page.getByTestId("terminal-host")).toBeVisible();
  await expect.poll(async () => (await readCallArgs(page, "connect_terminal")).length).toBe(1);
  const [connect] = await readCallArgs(page, "connect_terminal");
  if (connect === undefined) throw new Error("connect_terminal が届いていない");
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

const rows = (page: Page) => page.getByTestId("terminal-host").locator(".xterm-rows > div");
const hint = (page: Page) => page.getByTestId("terminal-host").locator(".arin-link-hint");

/** 行 n(0 から)の左から offset ピクセルの位置へマウスを動かす。 */
async function hoverRow(page: Page, n: number, offset = 30): Promise<{ x: number; y: number }> {
  const box = await rows(page).nth(n).boundingBox();
  if (box === null) throw new Error(`${n + 1} 行目の大きさが取れない`);
  const point = { x: box.x + offset, y: box.y + box.height / 2 };
  // xterm.js はマウスの動きでリンクを探す。いったん外から入れる
  await page.mouse.move(point.x, point.y + 200);
  await page.mouse.move(point.x, point.y, { steps: 4 });
  return point;
}

async function metaClick(page: Page, point: { x: number; y: number }): Promise<void> {
  await page.keyboard.down("Meta");
  await page.mouse.click(point.x, point.y);
  await page.keyboard.up("Meta");
}

const openedUrls = async (page: Page) => (await readCallArgs(page, "open_url")).map((c) => c.url);

function shotPath(name: string): string {
  const configFile = test.info().config.configFile;
  if (configFile === undefined) throw new Error("Playwright の設定ファイルの場所が分からない");
  return `${configFile.slice(0, configFile.lastIndexOf("/"))}/testreport/e2e/m6/${name}.png`;
}

test.afterEach(async ({ page }) => {
  const reported = await readCallArgs(page, "report_frontend_error");
  expect(reported.map((r) => r.message), "画面の失敗が Rust へ報告された").toEqual([]);
});

test("URL の上に乗せると行き先と_⌘クリックで開く_を出し_⌘クリックで_open_url_を 1 回呼ぶ。⌘ なしでは呼ばない", async ({
  page,
}) => {
  const channelId = await openTerminal(page);
  await sendAndWait(page, channelId, ["https://example.com/a?b=c done\r\n", "$ "]);
  await expect(rows(page).nth(0)).toHaveText("https://example.com/a?b=c done");

  const point = await hoverRow(page, 0);
  await expect(hint(page)).toBeVisible();
  await expect(hint(page)).toHaveText(/https:\/\/example\.com\/a\?b=c\s*⌘クリックで開く/u);

  await page.mouse.click(point.x, point.y);
  await page.waitForTimeout(200);
  expect(await openedUrls(page)).toEqual([]);

  await hoverRow(page, 0);
  await metaClick(page, point);
  await expect.poll(() => openedUrls(page)).toEqual(["https://example.com/a?b=c"]);
});

test("OSC 8 のリンクは表示の文字ではなく行き先を札に出し_⌘クリックで行き先を送る", async ({ page }) => {
  const channelId = await openTerminal(page);
  await sendAndWait(page, channelId, ["\x1b]8;;https://example.org/real\x1b\\docs here\x1b]8;;\x1b\\\r\n", "$ "]);
  await expect(rows(page).nth(0)).toHaveText("docs here");

  const point = await hoverRow(page, 0, 12);
  await expect(hint(page)).toContainText("https://example.org/real");
  await metaClick(page, point);
  await expect.poll(() => openedUrls(page)).toEqual(["https://example.org/real"]);
});

test("OSC 8 の行き先のホストが長くても札はホストを切らずに全部見せ_切るのはパス以降だけ", async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 600 });
  const channelId = await openTerminal(page);
  const host = `github.com.${"a".repeat(60)}.${"b".repeat(60)}.evil.com`;
  const target = `https://${host}/${"p".repeat(300)}`;
  await sendAndWait(page, channelId, [`\x1b]8;;${target}\x1b\\github.com\x1b]8;;\x1b\\\r\n`, "$ "]);

  await hoverRow(page, 0, 12);
  const hostPart = hint(page).locator(".arin-link-hint__host");
  await expect(hostPart).toHaveText(`https://${host}`);
  await expect(hint(page).locator(".arin-link-hint__path")).toHaveText(`/${"p".repeat(300)}`);
  // ホストの要素ははみ出して隠れていない(右端まで札の中に見えている)
  const box = await hostPart.evaluate((el) => {
    const hostRect = el.getBoundingClientRect();
    const hintRect = (el.closest(".arin-link-hint") as HTMLElement).getBoundingClientRect();
    return {
      clipped: el.scrollWidth > el.clientWidth + 1,
      inside: hostRect.right <= hintRect.right + 0.5 && hostRect.left >= hintRect.left - 0.5,
    };
  });
  expect(box).toEqual({ clipped: false, inside: true });
});

test("Rust が拒んだら何も開かず_理由を知らせに出す", async ({ page }) => {
  const channelId = await openTerminal(page);
  await setMockReply(page, "open_url", { error: "ユーザー名やパスワードを含む URL は開きません" });
  await sendAndWait(page, channelId, ["https://user:pass@example.com/\r\n", "$ "]);

  const point = await hoverRow(page, 0);
  await metaClick(page, point);
  await expect(page.getByTestId("tree-notice")).toContainText("ユーザー名やパスワードを含む URL は開きません");
});

for (const colorScheme of ["light", "dark"] as const) {
  test(`URL のホバーの画像を撮る_${colorScheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    const channelId = await openTerminal(page);
    await sendAndWait(page, channelId, ["詳細は https://github.com/froggugugugu/arin-term/releases を見てください\r\n", "$ "]);
    await hoverRow(page, 0, 120);
    await expect(hint(page)).toBeVisible();
    await page.screenshot({ path: shotPath(`terminal-link-hover-${colorScheme}`) });
  });
}
