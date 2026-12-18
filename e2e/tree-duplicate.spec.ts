// 複製(T59e。FR-034)。
//
// ツリーの右クリックのメニューの「複製」で duplicate_entry をプロジェクトの ID と相対パスで呼び、済んだら親を読み直して
// 複製を選ぶ。名前の規則と上書きしないことは Rust のテスト(crates/arin-core/tests/fileops_duplicate.rs・
// src-tauri/tests/fileops_commands.rs)で確かめる。ここではマウスを使わず、キーボード(矢印・Shift+F10)で操作する。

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
  setMockListing,
  setMockReply,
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

/** src を開いた状態で画面を開き、準備完了まで待つ。 */
async function open(page: Page): Promise<void> {
  await installTauriMock(
    page,
    { get_app_snapshot: { ok: projectsSnapshot([APP]) }, get_tree_expanded: { ok: ["src"] } },
    { [listingKey(APP.id, "")]: listed(ROOT), [listingKey(APP.id, "src")]: listed(SRC) },
  );
  await page.goto("/");
  await expect
    .poll(async () => (await readRecordedCalls(page)).map((call) => call.command))
    .toContain("notify_app_ready");
  await expect(row(page, "src/a.ts")).toBeVisible();
}

const row = (page: Page, path: string) => page.locator(`[data-testid="tree-row"][data-path="${path}"]`);
const menu = (page: Page) => page.getByTestId("context-menu");
const menuItem = (page: Page, label: string) => menu(page).getByRole("menuitem", { name: label, exact: true });

/** ツリーにフォーカスを入れ、↓ を count 回押して行を選び、Shift+F10 でメニューを開く。 */
async function openMenuAt(page: Page, count: number): Promise<void> {
  await page.getByTestId("file-tree").focus();
  for (let i = 0; i < count; i++) await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Shift+F10");
  await expect(menu(page)).toBeVisible();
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

test.describe("複製(T59e)", () => {
  test("メニューの複製で相対パスを送り_済んだら複製を選ぶ", async ({ page }) => {
    await open(page);
    // src(1)→ src/a.ts(2)
    await openMenuAt(page, 2);
    await expect(row(page, "src/a.ts")).toHaveAttribute("aria-selected", "true");
    // キーは持たない(表に無い)。
    await expect(menuItem(page, "複製").locator(".context-menu__shortcut")).toHaveCount(0);

    await setMockReply(page, "duplicate_entry", { ok: { kind: "done", select: "src/a のコピー.ts" } });
    await setMockListing(page, listingKey(APP.id, "src"), listed([...SRC, ["a のコピー.ts", "file"]]));
    await menuItem(page, "複製").focus();
    await page.keyboard.press("Enter");

    await expect.poll(() => readCallArgs(page, "duplicate_entry")).toEqual([{ projectId: APP.id, path: "src/a.ts" }]);
    await expect(row(page, "src/a のコピー.ts")).toHaveAttribute("aria-selected", "true");
    await expect(menu(page)).toHaveCount(0);
  });

  test("失敗はツリーの知らせに出す", async ({ page }) => {
    await open(page);
    await openMenuAt(page, 2);
    await setMockReply(page, "duplicate_entry", {
      ok: { kind: "failed", message: "複製の名前に使える番号がありません(同じ名前の複製が多すぎます)" },
    });
    await menuItem(page, "複製").focus();
    await page.keyboard.press("Enter");

    await expect(page.getByTestId("tree-notice")).toContainText("複製の名前に使える番号がありません");
  });

  test("複数を選んでいるときは無効", async ({ page }) => {
    await open(page);
    await page.getByTestId("file-tree").focus();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Shift+ArrowDown");
    await page.keyboard.press("Shift+F10");
    await expect(menuItem(page, "複製")).toHaveAttribute("aria-disabled", "true");
    await expect(menuItem(page, "コピー")).not.toHaveAttribute("aria-disabled", "true");
  });
});

test.describe("画像(ライト・ダーク)", () => {
  for (const colorScheme of ["light", "dark"] as const) {
    test(`複製のメニューの画像を撮る_${colorScheme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
      await open(page);
      await openMenuAt(page, 2);
      await menuItem(page, "複製").focus();
      await page.screenshot({ path: shotPath(`tree-duplicate-menu-${colorScheme}`) });
    });
  }
});
