// M6 のターミナルの見た目の設定(T56b のターミナルの配色、T56a のフォントの種類。ADR-027 の 2・3)。
//
// どちらの外観の配色を使うかは Rust が決めて写しの terminalAppearance で届ける(画面は外観を判定しない)。偽の Rust 側は
// 写しを送り返さないので、テストが写しを作って流す。見た目は、ライトの外観のターミナルと設定画面の新しい項目を
// ライトとダークで testreport/e2e/m6/ に撮る(人が目で確かめる)。

import { expect, type Locator, type Page, test } from "@playwright/test";

import type { AppSnapshot } from "../src/ipc/generated/AppSnapshot";
import {
  emitEvent,
  installTauriMock,
  parseChannelId,
  projectsSnapshot,
  readCallArgs,
  readRecordedCalls,
  type SampleProject,
  sendChannelBytes,
  setMockReply,
  withTranslucency,
} from "./fixtures/tauriMock";

const APP: SampleProject = { id: "p-app", name: "app", color: "green", tabs: ["ターミナル 1"] };

async function open(page: Page, snapshot: AppSnapshot): Promise<void> {
  await installTauriMock(page, { get_app_snapshot: { ok: snapshot } });
  await page.goto("/");
  await expect
    .poll(async () => (await readRecordedCalls(page)).map((call) => call.command))
    .toContain("notify_app_ready");
}

/** 画像の置き場所(testreport/ は .gitignore 済み)。 */
function shotPath(name: string): string {
  const configFile = test.info().config.configFile;
  if (configFile === undefined) throw new Error("Playwright の設定ファイルの場所が分からない");
  return `${configFile.slice(0, configFile.lastIndexOf("/"))}/testreport/e2e/m6/${name}.png`;
}

const host = (page: Page) => page.locator('[data-testid="terminal-host"][data-terminal-id="p-app-t1"]');
const rows = (page: Page) => host(page).locator(".xterm-rows");
const background = (locator: Locator) => locator.evaluate((el) => getComputedStyle(el).backgroundColor);
const color = (locator: Locator) => locator.evaluate((el) => getComputedStyle(el).color);
const dialog = (page: Page) => page.getByRole("dialog", { name: "設定" });
const schemeSwitch = (page: Page) => page.getByTestId("terminal-color-scheme-switch");

/** ANSI の 16 色の見本を流す(画像で読みやすさを見る)。 */
async function writeSample(page: Page): Promise<void> {
  const connect = (await readCallArgs(page, "connect_terminal")).find((c) => c.terminalId === "p-app-t1");
  if (connect === undefined) throw new Error("connect_terminal が呼ばれていない");
  const channel = parseChannelId(connect.onOutput as string);
  const names = ["black", "red", "green", "yellow", "blue", "magenta", "cyan", "white"];
  const normal = names.map((name, i) => `\x1b[3${i}m${name}\x1b[0m`).join(" ");
  const bright = names.map((name, i) => `\x1b[9${i}m${name}\x1b[0m`).join(" ");
  await sendChannelBytes(page, channel, [
    "~/app $ ls --color\r\n",
    `${normal}\r\n`,
    `${bright}\r\n`,
    "\x1b[1mbold\x1b[0m \x1b[4munderline\x1b[0m \x1b[7mreverse\x1b[0m\r\n",
    "~/app $ ",
  ]);
}

test.describe("ターミナルの配色(T56b)", () => {
  test("写しの外観がライトなら明るい地と暗い文字、ダークなら今までどおり", async ({ page }) => {
    const light: AppSnapshot = { ...projectsSnapshot([APP]), terminalAppearance: "light" };
    await open(page, light);
    await expect(rows(page)).toHaveCount(1);
    const panel = page.getByRole("tabpanel");

    // 置き場所の地は白を透過の設定ぶん透かしたもの、xterm.js の文字はライトの前景
    await expect.poll(() => background(panel)).toBe("rgba(255, 255, 255, 0.8)");
    await expect.poll(() => color(rows(page))).toBe("rgb(29, 29, 31)");
    await emitEvent(page, "app-snapshot", withTranslucency(light, { terminal: 0 }));
    await expect.poll(() => background(panel)).toBe("rgb(255, 255, 255)");

    // ダークに替わると(OS の外観の変更・いつもダーク)、その場で黒い地と白い文字に戻る。シェルはつなぎ直さない
    await emitEvent(page, "app-snapshot", { ...light, terminalAppearance: "dark" });
    await expect.poll(() => background(panel)).toBe("rgba(0, 0, 0, 0.8)");
    await expect.poll(() => color(rows(page))).toBe("rgb(255, 255, 255)");
    const connects = (await readCallArgs(page, "connect_terminal")).filter((c) => c.terminalId === "p-app-t1");
    expect(connects).toHaveLength(1);
  });

  test("設定画面の外観の組に配色の切替があり、選ぶと set_terminal_color_scheme を送る", async ({ page }) => {
    await open(page, projectsSnapshot([APP]));
    await emitEvent(page, "menu-command", "open-settings");
    await expect(dialog(page)).toBeVisible();

    const follow = schemeSwitch(page).getByRole("radio", { name: "テーマに合わせる" });
    const dark = schemeSwitch(page).getByRole("radio", { name: "いつもダーク" });
    await expect(follow).toHaveAttribute("aria-checked", "true");
    await expect(dark).toHaveAttribute("aria-checked", "false");

    // 手元の WebKit はクリックの座標がずれることがあるので、キーで選ぶ(矢印で次の項目へ。SegmentedRadio)
    await follow.focus();
    await page.keyboard.press("ArrowRight");
    await expect.poll(() => readCallArgs(page, "set_terminal_color_scheme")).toEqual([{ scheme: "always-dark" }]);

    // 結果は写しで届く
    await emitEvent(page, "app-snapshot", { ...projectsSnapshot([APP]), terminalColorScheme: "always-dark" });
    await expect(dark).toHaveAttribute("aria-checked", "true");
  });

  for (const colorScheme of ["light", "dark"] as const) {
    test(`ターミナルと設定画面の画像を撮る_${colorScheme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
      await page.setViewportSize({ width: 1100, height: 720 });
      // 偽の Rust 側は外観を決めないので、エミュレートした外観をそのまま写しに入れる(テーマに合わせるのときの Rust の値)
      await open(page, { ...projectsSnapshot([APP]), terminalAppearance: colorScheme });
      await expect(rows(page)).toHaveCount(1);
      await writeSample(page);
      await expect(rows(page)).toContainText("reverse");
      await page.screenshot({ path: shotPath(`terminal-${colorScheme}`) });

      await emitEvent(page, "menu-command", "open-settings");
      await expect(dialog(page)).toBeVisible();
      await page.screenshot({ path: shotPath(`settings-${colorScheme}`) });
    });
  }
});

const fontInput = (page: Page) => page.getByTestId("font-family-input");
const fontFamilyOf = (locator: Locator) => locator.evaluate((el) => getComputedStyle(el).fontFamily);

test.describe("フォントの種類(T56a)", () => {
  test("写しの名前をターミナルとエディタの書体の並びの先頭に当て、既定に戻すと元の並び", async ({ page }) => {
    const base = projectsSnapshot([APP]);
    await open(page, { ...base, terminalFontFamily: "Menlo" });
    await expect(rows(page)).toHaveCount(1);
    await expect.poll(() => fontFamilyOf(rows(page))).toMatch(/^"?Menlo"?, monospace$/u);
    const editorFont = () =>
      page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--font-family-editor").trim());
    await expect.poll(editorFont).toBe('"Menlo", ui-monospace, "SF Mono", Menlo, monospace');

    await emitEvent(page, "app-snapshot", base);
    await expect.poll(() => fontFamilyOf(rows(page))).toBe("monospace");
    await expect.poll(editorFont).toBe('ui-monospace, "SF Mono", Menlo, monospace');
    // 書体を替えてもシェルはつなぎ直さない
    const connects = (await readCallArgs(page, "connect_terminal")).filter((c) => c.terminalId === "p-app-t1");
    expect(connects).toHaveLength(1);
  });

  test("入力欄は Return とフォーカスが外れたときに確定し、打鍵ごとには送らない", async ({ page }) => {
    await open(page, projectsSnapshot([APP]));
    await emitEvent(page, "menu-command", "open-settings");
    await expect(dialog(page)).toBeVisible();
    await expect(fontInput(page)).toHaveValue("");

    await fontInput(page).focus();
    await page.keyboard.type("SF Mono");
    expect(await readCallArgs(page, "set_terminal_font_family")).toEqual([]);
    await page.keyboard.press("Enter");
    await expect.poll(() => readCallArgs(page, "set_terminal_font_family")).toEqual([{ family: "SF Mono" }]);
    // Return は設定画面を閉じない
    await expect(dialog(page)).toBeVisible();

    // 写しが届くと入力欄も合う。「既定に戻す」が有効になる
    await emitEvent(page, "app-snapshot", { ...projectsSnapshot([APP]), terminalFontFamily: "SF Mono" });
    await expect(fontInput(page)).toHaveValue("SF Mono");
    await expect(dialog(page).getByRole("button", { name: "既定に戻す" })).toBeEnabled();

    // 空にしてフォーカスを外す(Tab)と既定に戻す
    await fontInput(page).focus();
    await page.keyboard.press("Meta+A");
    await page.keyboard.press("Backspace");
    await page.keyboard.press("Tab");
    await expect
      .poll(() => readCallArgs(page, "set_terminal_font_family"))
      .toEqual([{ family: "SF Mono" }, { family: "" }]);
  });

  test("検査を通らない名前は理由を入力欄の下に出す", async ({ page }) => {
    await open(page, projectsSnapshot([APP]));
    await setMockReply(page, "set_terminal_font_family", {
      error: "フォント名に使えない文字があります(引用符・; { } ( ) , / \\ などと改行)",
    });
    await emitEvent(page, "menu-command", "open-settings");
    await fontInput(page).focus();
    await page.keyboard.type("Menlo; x");
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("font-family-hint")).toContainText("フォント名に使えない文字");
    await expect(fontInput(page)).toHaveAttribute("aria-invalid", "true");
  });

  for (const colorScheme of ["light", "dark"] as const) {
    test(`フォントの入力欄の画像を撮る_${colorScheme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
      await page.setViewportSize({ width: 1100, height: 720 });
      await open(page, { ...projectsSnapshot([APP]), terminalAppearance: colorScheme, terminalFontFamily: "Menlo" });
      await expect(rows(page)).toHaveCount(1);
      await writeSample(page);
      await emitEvent(page, "menu-command", "open-settings");
      await expect(dialog(page)).toBeVisible();
      await expect(fontInput(page)).toHaveValue("Menlo");
      await page.screenshot({ path: shotPath(`settings-font-${colorScheme}`) });
    });
  }
});
