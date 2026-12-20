// このアプリケーションで開く(T59f。FR-034)。
//
// ツリーの右クリックのメニューの下の階層に、Rust が OS に問い合わせた候補(表示名と番号だけ。アプリのパスは届かない)を並べ、
// 選ぶと番号とプロジェクトの ID・相対パスで open_entry_with を呼ぶ。候補の作り方と開く直前の確かめ直しは Rust のテスト
// (crates/arin-core/src/open_with.rs・src-tauri/tests/desktop_commands.rs)で確かめる。マウスは使わず、キーボードで操作する。

import { expect, type Page, test } from "@playwright/test";

import type { EntryKind } from "../src/ipc/generated/EntryKind";
import {
  installTauriMock,
  listed,
  listingKey,
  projectsSnapshot,
  readCallArgs,
  readRecordedCalls,
  type SampleProject,
} from "./fixtures/tauriMock";

const APP: SampleProject = { id: "p-app", name: "app", color: "green", displayPath: "~/dev/app" };

type Entries = ReadonlyArray<readonly [string, EntryKind]>;
const ROOT: Entries = [
  ["src", "directory"],
  ["README.md", "file"],
];
const SRC: Entries = [
  ["a.ts", "file"],
  ["b.ts", "file"],
];
const APPS = [
  { id: 11, name: "テキストエディット", isDefault: true },
  { id: 12, name: "Visual Studio Code", isDefault: false },
  { id: 13, name: "Xcode", isDefault: false },
];

async function open(
  page: Page,
  apps: typeof APPS = APPS,
  terminalAppearance: "light" | "dark" = "dark",
): Promise<void> {
  await installTauriMock(
    page,
    {
      // ターミナルの配色は Rust が決めて写しで届く(T56b)。画像はテーマに合わせた値にする
      get_app_snapshot: { ok: projectsSnapshot([APP], { terminalAppearance }) },
      get_tree_expanded: { ok: ["src"] },
      list_open_with_apps: { ok: apps },
    },
    { [listingKey(APP.id, "")]: listed(ROOT), [listingKey(APP.id, "src")]: listed(SRC) },
  );
  await page.goto("/");
  await expect
    .poll(async () => (await readRecordedCalls(page)).map((call) => call.command))
    .toContain("notify_app_ready");
  await expect(row(page, "src/a.ts")).toBeVisible();
}

const row = (page: Page, path: string) => page.locator(`[data-testid="tree-row"][data-path="${path}"]`);
const menu = (page: Page) => page.getByTestId("context-menu").first();
const submenu = (page: Page) => page.locator(".context-menu--submenu");
const openWith = (page: Page) => menu(page).getByRole("menuitem", { name: /^このアプリケーションで開く/ });

/** ツリーにフォーカスを入れ、↓ を count 回押して行を選び、Shift+F10 でメニューを開く。 */
async function openMenuAt(page: Page, count: number): Promise<void> {
  await page.getByTestId("file-tree").focus();
  for (let i = 0; i < count; i++) await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Shift+F10");
  await expect(menu(page)).toBeVisible();
}

/** メニューの「このアプリケーションで開く」までフォーカスを動かし、→ で下の階層を開く。 */
async function openSubmenu(page: Page): Promise<void> {
  await openWith(page).focus();
  await page.keyboard.press("ArrowRight");
  await expect(submenu(page)).toBeVisible();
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

test.describe("このアプリケーションで開く(T59f)", () => {
  test("ファイルのメニューで候補を問い合わせ_選ぶと番号と相対パスだけを送る", async ({ page }) => {
    await open(page);
    await openMenuAt(page, 2);
    await expect.poll(() => readCallArgs(page, "list_open_with_apps")).toEqual([{ projectId: APP.id, path: "src/a.ts" }]);
    await expect(openWith(page)).not.toHaveAttribute("aria-disabled", "true");
    await expect(openWith(page)).toHaveAttribute("aria-haspopup", "menu");

    await openSubmenu(page);
    const items = submenu(page).getByRole("menuitem");
    await expect(items).toHaveText(["テキストエディット（既定）", "Visual Studio Code", "Xcode"]);
    // 印の欄(✓)は出さない。キーも付けない。
    await expect(submenu(page).locator(".context-menu__check")).toHaveCount(0);
    await expect(submenu(page).locator(".context-menu__shortcut")).toHaveCount(0);

    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await expect
      .poll(() => readCallArgs(page, "open_entry_with"))
      .toEqual([{ projectId: APP.id, path: "src/a.ts", appId: 12 }]);
    await expect(page.getByTestId("context-menu")).toHaveCount(0);
  });

  test("候補が無いときは無効の1行で_選んでも何も送らない", async ({ page }) => {
    await open(page, []);
    await openMenuAt(page, 2);
    await openSubmenu(page);
    const only = submenu(page).getByRole("menuitem");
    await expect(only).toHaveText(["候補がありません"]);
    await expect(only).toHaveAttribute("aria-disabled", "true");
    await page.keyboard.press("Enter");
    await expect(submenu(page)).toBeVisible();
    expect(await readCallArgs(page, "open_entry_with")).toEqual([]);
  });

  test("フォルダ・複数の選択では無効で問い合わせない", async ({ page }) => {
    await open(page);
    await openMenuAt(page, 1);
    await expect(openWith(page)).toHaveAttribute("aria-disabled", "true");
    await page.keyboard.press("Escape");

    await page.getByTestId("file-tree").focus();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Shift+ArrowDown");
    await page.keyboard.press("Shift+F10");
    await expect(openWith(page)).toHaveAttribute("aria-disabled", "true");
    expect(await readCallArgs(page, "list_open_with_apps")).toEqual([]);
  });
});

test.describe("画像(ライト・ダーク)", () => {
  for (const colorScheme of ["light", "dark"] as const) {
    test(`このアプリケーションで開くのメニューの画像を撮る_${colorScheme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
      await open(page, APPS, colorScheme);
      await openMenuAt(page, 2);
      await openSubmenu(page);
      await page.screenshot({ path: shotPath(`tree-open-with-menu-${colorScheme}`) });
    });
  }
});
