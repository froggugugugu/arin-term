// Finder などアプリの外からツリーへのドロップ(T60a。FR-031 の前半。ADR-028)。
//
// 実アプリでは Rust がウィンドウのドロップのイベントを受け、落とされたパスを預かって、画面へは位置・件数・番号だけを
// external-drag で送る。ここでは偽の Rust 側からそのイベントを流し(マウスは使わない)、位置の下の行が強調されることと、
// 落としたときに番号と置き先(プロジェクトの ID と相対パス)だけを付けて copy_external_drop を呼ぶことを確かめる。
// ツリーの外(ターミナルなど)へ落としたときは register_external_drop(今までどおりフォルダの登録)。
// 写し方(必ずコピー・範囲の検査・衝突)は Rust のテスト(crates/arin-core/tests/fileops_external_drop.rs・
// src-tauri/tests/fileops_commands.rs)で確かめる。

import { expect, type Page, test } from "@playwright/test";

import type { EntryKind } from "../src/ipc/generated/EntryKind";
import {
  emitEvent,
  installTauriMock,
  listed,
  listingKey,
  projectsSnapshot,
  readCallArgs,
  readRecordedCalls,
  type SampleProject,
  setMockReply,
} from "./fixtures/tauriMock";

const APP: SampleProject = { id: "p-app", name: "app", color: "green", displayPath: "~/dev/app" };

type Entries = ReadonlyArray<readonly [string, EntryKind]>;
const ROOT: Entries = [
  ["src", "directory"],
  ["README.md", "file"],
];
const SRC: Entries = [["a.ts", "file"]];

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
const header = (page: Page) => page.getByTestId("tree-header");

/** 要素の真ん中の位置(CSS ピクセル)。 */
async function centerOf(_page: Page, locator: ReturnType<Page["locator"]>): Promise<{ x: number; y: number }> {
  const box = await locator.boundingBox();
  if (box === null) throw new Error("要素の位置が分からない");
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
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

test.describe("Finder からツリーへのドロップ(T60a)", () => {
  test("フォルダの行の上では行を強調し_落とすと番号と置き先だけでコピーを呼ぶ", async ({ page }) => {
    await open(page);
    const src = await centerOf(page, row(page, "src"));

    await emitEvent(page, "external-drag", { kind: "over", ...src });
    await expect(row(page, "src")).toHaveAttribute("data-drop-active", "true");
    await page.screenshot({ path: shotPath("external-drop-folder-light") });

    // ファイルの行の上ではその親(ここでは src)を強調する(ツリーの中のドラッグと同じ)。
    await emitEvent(page, "external-drag", { kind: "over", ...(await centerOf(page, row(page, "src/a.ts"))) });
    await expect(row(page, "src")).toHaveAttribute("data-drop-active", "true");
    // README.md(ルートの直下のファイル)の上ではルートを強調する。
    await emitEvent(page, "external-drag", { kind: "over", ...(await centerOf(page, row(page, "README.md"))) });
    await expect(header(page)).toHaveAttribute("data-drop-active", "true");
    await expect(row(page, "src")).not.toHaveAttribute("data-drop-active", "true");

    await emitEvent(page, "external-drag", { kind: "drop", token: 5, count: 2, ...src });

    await expect.poll(() => readCallArgs(page, "copy_external_drop")).toEqual([{ token: 5, projectId: APP.id, destDir: "src" }]);
    expect(await readCallArgs(page, "register_external_drop")).toEqual([]);
    await expect(page.locator('[data-drop-active="true"]')).toHaveCount(0);
  });

  test("ダークでも行を強調する", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await open(page);
    await emitEvent(page, "external-drag", { kind: "over", ...(await centerOf(page, row(page, "src"))) });
    await expect(row(page, "src")).toHaveAttribute("data-drop-active", "true");
    await page.screenshot({ path: shotPath("external-drop-folder-dark") });
    await emitEvent(page, "external-drag", { kind: "leave" });
    await expect(page.locator('[data-drop-active="true"]')).toHaveCount(0);
  });

  test("衝突したら確認を出し_対処を付けて同じ番号で呼び直す", async ({ page }) => {
    await open(page);
    await setMockReply(page, "copy_external_drop", { ok: { kind: "conflict", name: "a.ts", total: 1 } });

    await emitEvent(page, "external-drag", { kind: "drop", token: 9, count: 1, ...(await centerOf(page, row(page, "src"))) });

    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toBeVisible();
    await setMockReply(page, "copy_external_drop", { ok: { kind: "done", select: "src/a 2.ts" } });
    await dialog.getByRole("button", { name: "両方残す" }).focus();
    await page.keyboard.press("Enter");

    await expect
      .poll(() => readCallArgs(page, "copy_external_drop"))
      .toEqual([
        { token: 9, projectId: APP.id, destDir: "src" },
        { token: 9, projectId: APP.id, destDir: "src", resolution: "keepBoth" },
      ]);
  });

  test("ツリーの外に落とすと今までどおりフォルダの登録を呼ぶ", async ({ page }) => {
    await open(page);
    const card = page.getByTestId("project-card").first();
    await emitEvent(page, "external-drag", { kind: "over", ...(await centerOf(page, card)) });
    await expect(page.locator('[data-drop-active="true"]')).toHaveCount(0);

    await emitEvent(page, "external-drag", { kind: "drop", token: 2, count: 1, ...(await centerOf(page, card)) });

    await expect.poll(() => readCallArgs(page, "register_external_drop")).toEqual([{ token: 2 }]);
    expect(await readCallArgs(page, "copy_external_drop")).toEqual([]);
  });
});
