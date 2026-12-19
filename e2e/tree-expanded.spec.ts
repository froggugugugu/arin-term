// ツリーの展開状態の保存と復元(T59a。FR-020)。
//
// 保存値の読み書き(上限・重なり・浅い順)は Rust が持つ(crates/arin-core/src/project/store.rs)。偽の Rust 側で
// get_tree_expanded の応答を置いて画面を開き、開き直したツリーの行と、送られた set_tree_expanded の引数を見る。
// マウスを使わない(開閉はキーボード)。

import { expect, type Page, test } from "@playwright/test";

import {
  installTauriMock,
  listed,
  listingKey,
  type MockListing,
  projectsSnapshot,
  readCallArgs,
  readRecordedCalls,
  type SampleProject,
} from "./fixtures/tauriMock";

const APP: SampleProject = { id: "p-app", name: "app", color: "green", displayPath: "~/dev/app" };

const LISTINGS: Record<string, MockListing> = {
  [listingKey(APP.id, "")]: listed([
    ["docs", "directory"],
    ["src", "directory"],
    ["README.md", "file"],
  ]),
  [listingKey(APP.id, "src")]: listed([
    ["lib", "directory"],
    ["main.ts", "file"],
  ]),
  [listingKey(APP.id, "src/lib")]: listed([["util.ts", "file"]]),
  [listingKey(APP.id, "docs")]: listed([["guide.md", "file"]]),
};

async function open(page: Page, saved: readonly string[]): Promise<void> {
  await installTauriMock(
    page,
    { get_app_snapshot: { ok: projectsSnapshot([APP]) }, get_tree_expanded: { ok: [...saved] } },
    LISTINGS,
  );
  await page.goto("/");
  await expect
    .poll(async () => (await readRecordedCalls(page)).map((call) => call.command))
    .toContain("notify_app_ready");
}

const rows = (page: Page) => page.getByTestId("tree-row");
const row = (page: Page, path: string) => page.locator(`[data-testid="tree-row"][data-path=${JSON.stringify(path)}]`);

async function rowPaths(page: Page): Promise<string[]> {
  return rows(page).evaluateAll((elements) => elements.map((el) => el.getAttribute("data-path") ?? ""));
}

async function savedPaths(page: Page): Promise<unknown[]> {
  return (await readCallArgs(page, "set_tree_expanded")).map((args) => args.paths);
}

test.afterEach(async ({ page }) => {
  const reported = await readCallArgs(page, "report_frontend_error");
  expect(reported.map((r) => r.message), "画面の失敗が Rust へ報告された").toEqual([]);
});

test.describe("展開状態の保存と復元(T59a)", () => {
  test("起動すると保存値のフォルダが親から順に開き_保存値と同じなら送らない", async ({ page }) => {
    await open(page, ["src", "src/lib"]);

    await expect
      .poll(() => rowPaths(page))
      .toEqual(["docs", "src", "src/lib", "src/lib/util.ts", "src/main.ts", "README.md"]);
    await expect(row(page, "src/lib")).toHaveAttribute("aria-expanded", "true");
    expect(await readCallArgs(page, "get_tree_expanded")).toEqual([{ projectId: APP.id }]);
    // 送るまでの待ち(400ms)を過ぎても送らない
    await page.waitForTimeout(800);
    expect(await savedPaths(page)).toEqual([]);
  });

  test("無くなったフォルダは黙って外し_外した形を送る", async ({ page }) => {
    await open(page, ["gone", "src", "src/removed", "src/removed/deep"]);

    await expect.poll(() => rowPaths(page)).toEqual(["docs", "src", "src/lib", "src/main.ts", "README.md"]);
    await expect.poll(() => savedPaths(page)).toEqual([["src"]]);
    await expect(page.getByRole("alert")).toHaveCount(0);
  });

  test("キーボードで開くと少し待って見えている展開を送る", async ({ page }) => {
    await open(page, []);
    await expect.poll(() => rowPaths(page)).toEqual(["docs", "src", "README.md"]);

    await page.getByTestId("file-tree").focus();
    await page.keyboard.press("ArrowDown");
    await expect(row(page, "docs")).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("ArrowRight");
    await expect(row(page, "docs/guide.md")).toBeVisible();

    await expect.poll(() => savedPaths(page)).toEqual([["docs"]]);
    expect(await readCallArgs(page, "set_tree_expanded")).toEqual([{ projectId: APP.id, paths: ["docs"] }]);

    // 閉じると空を送る
    await page.keyboard.press("ArrowLeft");
    await expect(row(page, "docs/guide.md")).toHaveCount(0);
    await expect.poll(() => savedPaths(page)).toEqual([["docs"], []]);
  });
});
