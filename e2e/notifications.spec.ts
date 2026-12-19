// アテンションの macOS 通知の設定(T57f、ADR-026)。偽の Rust 側(fixtures/tauriMock.ts)の set_notifications の応答と、
// 写しの notifications で表示を確かめる。通知そのもの・許可の確認は Rust のテスト(偽の口)と、署名済みの .app で本人が見る。
// 手元の Playwright はクリックの座標がずれることがあるので、切替はキーボード(フォーカス + Space)で押す。

import { expect, type Page, test } from "@playwright/test";

import type { AppSnapshot } from "../src/ipc/generated/AppSnapshot";
import {
  emitEvent,
  installTauriMock,
  readCallArgs,
  readRecordedCalls,
  sampleSnapshot,
  type TauriMockConfig,
} from "./fixtures/tauriMock";

const DENIED =
  "通知が許可されていません。システム設定の「通知」で Arin を許可してください(署名の無い .app では使えないことがあります)";

async function open(page: Page, overrides: Partial<TauriMockConfig> = {}, snapshot: AppSnapshot = sampleSnapshot()) {
  await installTauriMock(page, { get_app_snapshot: { ok: snapshot }, ...overrides });
  await page.goto("/");
  await expect
    .poll(async () => (await readRecordedCalls(page)).map((call) => call.command))
    .toContain("notify_app_ready");
  await emitEvent(page, "menu-command", "open-settings");
  await expect(page.getByTestId("settings-dialog")).toBeVisible();
}

async function press(page: Page) {
  await page.getByTestId("notifications-switch").focus();
  await page.keyboard.press("Space");
}

function shotPath(name: string): string {
  const configFile = test.info().config.configFile;
  if (configFile === undefined) throw new Error("Playwright の設定ファイルの場所が分からない");
  return `${configFile.slice(0, configFile.lastIndexOf("/"))}/testreport/e2e/m6/${name}.png`;
}

test.afterEach(async ({ page }) => {
  const reported = await readCallArgs(page, "report_frontend_error");
  expect(reported.map((r) => r.message), "画面の失敗が Rust へ報告された").toEqual([]);
});

test("既定はオフで起動時に許可を求めない_押すと_set_notifications_を送り写しで表示が替わる", async ({ page }) => {
  const snapshot = sampleSnapshot();
  await open(page, {}, snapshot);
  const toggle = page.getByTestId("notifications-switch");
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  expect(await readCallArgs(page, "set_notifications"), "開いただけで許可を求めた").toEqual([]);

  await press(page);
  await expect.poll(() => readCallArgs(page, "set_notifications")).toEqual([{ enabled: true }]);
  await emitEvent(page, "app-snapshot", { ...snapshot, notifications: true });
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  await expect(page.getByTestId("notifications-hint")).toHaveText("ベルなどを受けたとき、見ていなければ。出力の中身は載せない");

  await press(page);
  await expect.poll(() => readCallArgs(page, "set_notifications")).toEqual([{ enabled: true }, { enabled: false }]);
});

test("許可が取れなければ理由を出してオフのまま", async ({ page }) => {
  await open(page, { set_notifications: { error: DENIED } });
  const toggle = page.getByTestId("notifications-switch");

  await press(page);
  const hint = page.getByTestId("notifications-hint");
  await expect(hint).toHaveText(DENIED);
  await expect(hint).toHaveClass(/settings-row__hint--error/);
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  await expect(toggle).toHaveAttribute("aria-busy", "false");
});

test("OS の設定で取り消されて Rust が_オフに戻したら_写しの理由を出し_切り替えると消える", async ({ page }) => {
  const snapshot = { ...sampleSnapshot(), notifications: true };
  await open(page, {}, snapshot);
  const toggle = page.getByTestId("notifications-switch");
  const hint = page.getByTestId("notifications-hint");
  await expect(toggle).toHaveAttribute("aria-checked", "true");

  // 通知を出そうとして許可が無いと分かった(Rust が OFF に戻して理由を写しに載せる)
  await emitEvent(page, "app-snapshot", { ...snapshot, notifications: false, notificationsNotice: DENIED });
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  await expect(hint).toHaveText(DENIED);
  await expect(hint).toHaveClass(/settings-row__hint--error/);

  // 本人が ON にし直して許可が取れた(Rust が理由を消す)
  await press(page);
  await expect.poll(() => readCallArgs(page, "set_notifications")).toEqual([{ enabled: true }]);
  await emitEvent(page, "app-snapshot", { ...snapshot, notifications: true, notificationsNotice: null });
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  await expect(hint).toHaveText("ベルなどを受けたとき、見ていなければ。出力の中身は載せない");
});

for (const colorScheme of ["light", "dark"] as const) {
  test(`通知の行の画像を撮る_${colorScheme}`, async ({ page }) => {
    await page.setViewportSize({ width: 960, height: 900 });
    await page.emulateMedia({ colorScheme });
    await open(page, { set_notifications: { error: DENIED } });
    await expect(page.getByTestId("notifications-row")).toBeVisible();
    await page.screenshot({ path: shotPath(`notifications-settings-${colorScheme}`) });
    await press(page);
    await expect(page.getByTestId("notifications-hint")).toHaveText(DENIED);
    await page.screenshot({ path: shotPath(`notifications-denied-${colorScheme}`) });
  });
}
