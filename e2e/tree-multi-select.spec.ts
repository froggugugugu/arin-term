// ツリーの複数の選択(⌘クリック・⇧クリック・⇧↑・⇧↓)と、選んだ項目をまとめてドラッグで移す・写す操作。
//
// ドラッグは pointer のイベントで自前に作っているので、page.mouse でそのまま再現できる(e2e/tree-dnd.spec.ts と同じ)。
// 偽の Rust 側(fixtures/tauriMock.ts)のフォルダごとの応答を置いて画面を開き、選ばれた行と呼ばれたコマンドを見る。

import { expect, type Locator, type Page, test } from "@playwright/test";

import type { EntryKind } from "../src/ipc/generated/EntryKind";
import {
  installTauriMock,
  listed,
  listingKey,
  type MockListing,
  projectsSnapshot,
  readCallArgs,
  readRecordedCalls,
  type SampleProject,
  setMockReply,
} from "./fixtures/tauriMock";

const APP: SampleProject = { id: "p-app", name: "app", color: "green", displayPath: "~/dev/app" };

type Entries = ReadonlyArray<readonly [string, EntryKind]>;

const ROOT_ENTRIES: Entries = [
  ["docs", "directory"],
  ["src", "directory"],
  ["README.md", "file"],
  ["a.md", "file"],
  ["b.md", "file"],
  ["c.md", "file"],
];

function appListings(): Record<string, MockListing> {
  return {
    [listingKey(APP.id, "")]: listed(ROOT_ENTRIES),
    [listingKey(APP.id, "src")]: listed([["main.ts", "file"]]),
    [listingKey(APP.id, "docs")]: listed([]),
  };
}

async function open(page: Page): Promise<void> {
  await installTauriMock(page, { get_app_snapshot: { ok: projectsSnapshot([APP]) } }, appListings());
  await page.goto("/");
  await expect
    .poll(async () => (await readRecordedCalls(page)).map((call) => call.command))
    .toContain("notify_app_ready");
  await expect(row(page, "README.md")).toBeVisible();
}

const row = (page: Page, path: string) => page.locator(`[data-testid="tree-row"][data-path=${JSON.stringify(path)}]`);
const ghost = (page: Page) => page.getByTestId("tree-drag-ghost");
const moveDialog = (page: Page) => page.getByTestId("move-confirm-dialog");
const conflictDialog = (page: Page) => page.getByTestId("tree-conflict-dialog");
const menu = (page: Page) => page.getByTestId("context-menu");

/** 選んでいる行のパス(上から順)。 */
async function selectedPaths(page: Page): Promise<string[]> {
  return page
    .locator('[data-testid="tree-row"][aria-selected="true"]')
    .evaluateAll((elements) => elements.map((el) => el.getAttribute("data-path") ?? ""));
}

async function centerOf(locator: Locator): Promise<{ x: number; y: number }> {
  const box = await locator.boundingBox();
  if (box === null) throw new Error("要素の大きさが取れない");
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** source の名前の上で押して動かし、target の上で離す。 */
async function dragAndDrop(page: Page, source: Locator, target: Locator): Promise<void> {
  const from = await centerOf(source.locator(".tree-row__name"));
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 6, from.y + 6, { steps: 3 });
  await expect(ghost(page)).toBeVisible();
  const to = await centerOf(target);
  await page.mouse.move(to.x, to.y, { steps: 4 });
  await page.mouse.up();
}

test.describe("複数の選択", () => {
  test("command_クリックで1つずつ足す・外す", async ({ page }) => {
    await open(page);

    await row(page, "README.md").click();
    await row(page, "b.md").click({ modifiers: ["Meta"] });
    await row(page, "docs").click({ modifiers: ["Meta"] });
    expect(await selectedPaths(page)).toEqual(["docs", "README.md", "b.md"]);
    await expect(page.getByTestId("file-tree")).toHaveAttribute("aria-multiselectable", "true");

    await row(page, "README.md").click({ modifiers: ["Meta"] });
    expect(await selectedPaths(page)).toEqual(["docs", "b.md"]);

    // 修飾キーなしのクリックは、その行だけの選択に戻す。
    await row(page, "docs").click();
    expect(await selectedPaths(page)).toEqual(["docs"]);
  });

  test("shift_クリックで範囲を選び_起点は動かない", async ({ page }) => {
    await open(page);

    await row(page, "README.md").click();
    await row(page, "c.md").click({ modifiers: ["Shift"] });
    expect(await selectedPaths(page)).toEqual(["README.md", "a.md", "b.md", "c.md"]);

    await row(page, "src").click({ modifiers: ["Shift"] });
    expect(await selectedPaths(page)).toEqual(["src", "README.md"]);
  });

  test("shift_と上下の矢印で範囲を伸び縮みさせる", async ({ page }) => {
    await open(page);

    await row(page, "a.md").click();
    await page.keyboard.press("Shift+ArrowDown");
    await page.keyboard.press("Shift+ArrowDown");
    expect(await selectedPaths(page)).toEqual(["a.md", "b.md", "c.md"]);

    await page.keyboard.press("Shift+ArrowUp");
    expect(await selectedPaths(page)).toEqual(["a.md", "b.md"]);

    // 起点をまたいで上へ。
    await page.keyboard.press("Shift+ArrowUp");
    await page.keyboard.press("Shift+ArrowUp");
    expect(await selectedPaths(page)).toEqual(["README.md", "a.md"]);

    // 修飾キーなしの矢印は 1 つの選択に戻す。
    await page.keyboard.press("ArrowDown");
    expect(await selectedPaths(page)).toEqual(["a.md"]);
  });
});

test.describe("複数の項目のドラッグ", () => {
  test("選んだ項目をまとめてフォルダへ落とすと_確認は1回で_順に移す", async ({ page }) => {
    await open(page);
    await row(page, "a.md").click();
    await row(page, "c.md").click({ modifiers: ["Shift"] });

    const from = await centerOf(row(page, "b.md").locator(".tree-row__name"));
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + 6, from.y + 6, { steps: 3 });
    await expect(ghost(page)).toHaveText("3 項目");
    // 掴んでも選択はそのまま。
    expect(await selectedPaths(page)).toEqual(["a.md", "b.md", "c.md"]);
    const to = await centerOf(row(page, "docs"));
    await page.mouse.move(to.x, to.y, { steps: 4 });
    await expect(row(page, "docs")).toHaveAttribute("data-drop-active", "true");
    await page.mouse.up();

    await expect(moveDialog(page).getByRole("heading")).toHaveText("3 項目を「docs」に移動しますか?");
    expect(await readCallArgs(page, "move_entry")).toEqual([]);
    await moveDialog(page).getByRole("button", { name: "移動" }).click();

    await expect
      .poll(() => readCallArgs(page, "move_entry"))
      .toEqual([
        { projectId: APP.id, source: "a.md", destDir: "docs" },
        { projectId: APP.id, source: "b.md", destDir: "docs" },
        { projectId: APP.id, source: "c.md", destDir: "docs" },
      ]);
    await expect(moveDialog(page)).toHaveCount(0);
  });

  test("option_を押して落とすと確認なしで順に写す", async ({ page }) => {
    await open(page);
    await row(page, "a.md").click();
    await row(page, "c.md").click({ modifiers: ["Meta"] });

    await page.keyboard.down("Alt");
    await dragAndDrop(page, row(page, "a.md"), row(page, "docs"));
    await page.keyboard.up("Alt");

    await expect
      .poll(() => readCallArgs(page, "copy_entry"))
      .toEqual([
        { projectId: APP.id, source: "a.md", destDir: "docs" },
        { projectId: APP.id, source: "c.md", destDir: "docs" },
      ]);
    await expect(moveDialog(page)).toHaveCount(0);
  });

  test("途中で同じ名前に当たったら止まり_対処を選ぶと続きを写す", async ({ page }) => {
    await open(page);
    await setMockReply(page, "copy_entry", { ok: { kind: "conflict", name: "a.md", total: 1 } });
    await row(page, "a.md").click();
    await row(page, "b.md").click({ modifiers: ["Meta"] });

    await page.keyboard.down("Alt");
    await dragAndDrop(page, row(page, "a.md"), row(page, "docs"));
    await page.keyboard.up("Alt");

    await expect(conflictDialog(page)).toBeVisible();
    expect(await readCallArgs(page, "copy_entry")).toHaveLength(1);
    await setMockReply(page, "copy_entry", { ok: { kind: "done", select: null } });
    await conflictDialog(page).getByRole("button", { name: "両方残す" }).click();

    await expect
      .poll(() => readCallArgs(page, "copy_entry"))
      .toEqual([
        { projectId: APP.id, source: "a.md", destDir: "docs" },
        { projectId: APP.id, source: "a.md", destDir: "docs", resolution: "keepBoth" },
        { projectId: APP.id, source: "b.md", destDir: "docs" },
      ]);
  });

  test("選択の外の行を掴むとその行だけを動かす", async ({ page }) => {
    await open(page);
    await row(page, "a.md").click();
    await row(page, "b.md").click({ modifiers: ["Meta"] });

    await dragAndDrop(page, row(page, "README.md"), row(page, "docs"));

    await expect(moveDialog(page).getByRole("heading")).toHaveText("「README.md」を「docs」に移動しますか?");
    expect(await selectedPaths(page)).toEqual(["README.md"]);
  });
});

test.describe("複数の選択のメニューとキー", () => {
  test("選択の中の右クリックは選択を変えず_1つの項目が相手の操作を無効にする", async ({ page }) => {
    await open(page);
    await row(page, "a.md").click();
    await row(page, "b.md").click({ modifiers: ["Meta"] });

    await row(page, "a.md").click({ button: "right" });
    expect(await selectedPaths(page)).toEqual(["a.md", "b.md"]);
    await expect(menu(page).getByRole("menuitem", { name: "ゴミ箱に入れる" })).toHaveAttribute("aria-disabled", "true");
    await expect(menu(page).getByRole("menuitem", { name: "名称変更…" })).toHaveAttribute("aria-disabled", "true");
    await expect(menu(page).getByRole("menuitem", { name: "新規ターミナル" })).not.toHaveAttribute(
      "aria-disabled",
      "true",
    );
    for (const name of ["切り取り", "コピー"]) {
      await expect(menu(page).getByRole("menuitem", { name, exact: true })).not.toHaveAttribute(
        "aria-disabled",
        "true",
      );
    }
    await page.keyboard.press("Escape");

    // 選択の外の行の右クリックは、その行だけを選ぶ(今までどおり)。
    await row(page, "c.md").click({ button: "right" });
    expect(await selectedPaths(page)).toEqual(["c.md"]);
    await expect(menu(page).getByRole("menuitem", { name: "ゴミ箱に入れる" })).not.toHaveAttribute(
      "aria-disabled",
      "true",
    );
  });

  test("メニューの切り取りとコピーは_選んだ項目の全部を相手にする", async ({ page }) => {
    await open(page);
    await row(page, "a.md").click();
    await row(page, "c.md").click({ modifiers: ["Meta"] });
    await row(page, "docs").click({ modifiers: ["Meta"] });

    await row(page, "c.md").click({ button: "right" });
    await menu(page).getByRole("menuitem", { name: "コピー", exact: true }).click();
    await expect
      .poll(() => readCallArgs(page, "copy_entries"))
      .toEqual([{ projectId: APP.id, paths: ["docs", "a.md", "c.md"] }]);

    await row(page, "a.md").click({ button: "right" });
    await menu(page).getByRole("menuitem", { name: "切り取り", exact: true }).click();
    await expect
      .poll(() => readCallArgs(page, "cut_entries"))
      .toEqual([{ projectId: APP.id, paths: ["docs", "a.md", "c.md"] }]);
    expect(await selectedPaths(page)).toEqual(["docs", "a.md", "c.md"]);
  });

  test("メニューの相対パス・絶対パスのコピーは_選んだ項目の全部を見えている順に送る(T59d)", async ({ page }) => {
    await open(page);
    await row(page, "c.md").click();
    await row(page, "a.md").click({ modifiers: ["Meta"] });

    await row(page, "c.md").click({ button: "right" });
    await menu(page).getByRole("menuitem", { name: "相対パスをコピー" }).click();
    await row(page, "a.md").click({ button: "right" });
    await menu(page).getByRole("menuitem", { name: "絶対パスをコピー" }).click();
    // 改行でつなぐのは Rust(画面はパスの並びだけを送る。文字列は src-tauri/tests/desktop_commands.rs)。
    await expect
      .poll(() => readCallArgs(page, "copy_entry_paths"))
      .toEqual([
        { projectId: APP.id, paths: ["a.md", "c.md"], kind: "relative" },
        { projectId: APP.id, paths: ["a.md", "c.md"], kind: "absolute" },
      ]);
    expect(await readCallArgs(page, "copy_entry_path")).toEqual([]);
    expect(await selectedPaths(page)).toEqual(["a.md", "c.md"]);
  });

  test("複数を選んでいるあいだは_enter_で開かない", async ({ page }) => {
    await open(page);
    await row(page, "docs").click();
    await row(page, "src").click({ modifiers: ["Meta"] });

    await page.keyboard.press("Enter");
    await page.waitForTimeout(200);

    await expect(row(page, "src")).toHaveAttribute("aria-expanded", "false");
    expect(await readCallArgs(page, "open_entry")).toEqual([]);
    // 1 つに戻すと今までどおり開く。
    await row(page, "src").click();
    await page.keyboard.press("Enter");
    await expect(row(page, "src")).toHaveAttribute("aria-expanded", "true");
  });

  test("複数を選んでいるあいだは_ゴミ箱のキーで何も消さない", async ({ page }) => {
    await open(page);
    await row(page, "a.md").click();
    await row(page, "b.md").click({ modifiers: ["Meta"] });

    await page.keyboard.press("Meta+Backspace");
    await page.waitForTimeout(200);

    expect(await readCallArgs(page, "trash_entry")).toEqual([]);
    expect(await selectedPaths(page)).toEqual(["a.md", "b.md"]);
  });
});
