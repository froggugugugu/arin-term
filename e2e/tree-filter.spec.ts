// ファイル名の絞り込み(T59c。FR-021)。
//
// ツリーの下端の帯の入力欄に名前の一部を入れると、開いているフォルダの中の当たる項目とその祖先だけが残る。
// 開いた状態は保存した展開状態の復元で作り、入力は fill()・キーボードで行う(マウスを使わない)。

import { expect, type Page, test } from "@playwright/test";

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
} from "./fixtures/tauriMock";

const APP: SampleProject = { id: "p-app", name: "app", color: "green", displayPath: "~/dev/app" };

type Entries = ReadonlyArray<readonly [string, EntryKind]>;
const ROOT: Entries = [
  ["docs", "directory"],
  ["src", "directory"],
  ["vendor", "directory"],
  ["README.md", "file"],
];
const SRC: Entries = [
  ["lib", "directory"],
  ["main.ts", "file"],
  ["style.css", "file"],
];
const LIB: Entries = [
  ["util.ts", "file"],
  ["設計メモ.md", "file"],
];

function listings(extra: Record<string, MockListing> = {}): Record<string, MockListing> {
  return {
    [listingKey(APP.id, "")]: listed(ROOT),
    [listingKey(APP.id, "src")]: listed(SRC),
    [listingKey(APP.id, "src/lib")]: listed(LIB),
    [listingKey(APP.id, "docs")]: listed([["guide.ts", "file"]]),
    ...extra,
  };
}

/** 保存した展開状態 expanded で画面を開き、準備完了まで待つ。 */
async function open(
  page: Page,
  expanded: readonly string[],
  extra: Record<string, MockListing> = {},
  ready = "README.md",
): Promise<void> {
  await installTauriMock(
    page,
    { get_app_snapshot: { ok: projectsSnapshot([APP]) }, get_tree_expanded: { ok: [...expanded] } },
    listings(extra),
  );
  await page.goto("/");
  await expect
    .poll(async () => (await readRecordedCalls(page)).map((call) => call.command))
    .toContain("notify_app_ready");
  await expect(row(page, ready)).toBeVisible();
}

const row = (page: Page, path: string) => page.locator(`[data-testid="tree-row"][data-path="${path}"]`);
const input = (page: Page) => page.getByTestId("tree-filter-input");

async function rowPaths(page: Page): Promise<string[]> {
  return page.getByTestId("tree-row").evaluateAll((els) => els.map((el) => el.getAttribute("data-path") ?? ""));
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

test.describe("ファイル名の絞り込み(T59c)", () => {
  test("名前の一部で当たる項目と祖先だけが残り_Esc_で元に戻る", async ({ page }) => {
    await open(page, ["src", "src/lib"]);
    const all = ["docs", "src", "src/lib", "src/lib/util.ts", "src/lib/設計メモ.md", "src/main.ts", "src/style.css", "vendor", "README.md"];
    await expect.poll(() => rowPaths(page)).toEqual(all);
    // 対象が開いているフォルダの中だけであることが、入力欄の空の表示で分かる。
    await expect(input(page)).toHaveAttribute("placeholder", "開いたフォルダ内を絞り込み");

    await input(page).fill("TS");
    // docs は閉じているので、中の guide.ts は対象にしない。
    await expect.poll(() => rowPaths(page)).toEqual(["src", "src/lib", "src/lib/util.ts", "src/main.ts"]);

    await input(page).fill("メモ");
    await expect.poll(() => rowPaths(page)).toEqual(["src", "src/lib", "src/lib/設計メモ.md"]);

    await input(page).press("Escape");
    await expect(input(page)).toHaveValue("");
    await expect.poll(() => rowPaths(page)).toEqual(all);
  });

  test("当たる項目が無ければ案内を出し_消すボタンで元に戻る", async ({ page }) => {
    await open(page, ["src"]);
    await input(page).fill("zzz");
    await expect(page.getByTestId("tree-placeholder")).toHaveText("一致する項目はありません");
    await expect(page.getByTestId("tree-filter-clear")).toBeVisible();

    await page.getByTestId("tree-filter-clear").press("Enter");
    await expect(input(page)).toHaveValue("");
    await expect(row(page, "src/main.ts")).toBeVisible();
    await expect(page.getByTestId("tree-filter-clear")).toHaveCount(0);
  });

  test("Tab_で入力欄に届き_Return_でツリーへ移り_矢印とメニューは見えている行に効く", async ({ page }) => {
    await open(page, ["src", "src/lib"]);
    await page.getByTestId("file-tree").focus();
    await page.keyboard.press("Tab");
    await expect(input(page)).toBeFocused();

    await page.keyboard.type("css");
    await expect.poll(() => rowPaths(page)).toEqual(["src", "src/style.css"]);
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("file-tree")).toBeFocused();

    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    await expect(row(page, "src/style.css")).toHaveAttribute("aria-selected", "true");
    // 末尾で止まる(隠れた行へは動かない)。
    await page.keyboard.press("ArrowDown");
    await expect(row(page, "src/style.css")).toHaveAttribute("aria-selected", "true");

    await page.keyboard.press("Shift+F10");
    await expect(page.getByRole("menu", { name: "style.css" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toHaveCount(0);
  });

  test("10_万行のフォルダでも絞り込んだ行の数だけになる", async ({ page }) => {
    const many: Entries = Array.from({ length: 100_000 }, (_, i) => [`file-${String(i + 1).padStart(6, "0")}.txt`, "file"] as const);
    await open(
      page,
      ["big"],
      {
        [listingKey(APP.id, "")]: listed([
          ["big", "directory"],
          ["README.md", "file"],
        ]),
        [listingKey(APP.id, "big")]: listed(many),
      },
      "big/file-000001.txt",
    );

    await input(page).fill("file-09999");
    // big と file-099990〜file-099999 の 10 件。
    await expect.poll(() => rowPaths(page)).toHaveLength(11);
    // 仮想スクロールの行の高さの合計も、絞り込んだ行の数だけになる。
    const rowsHeight = await page.locator(".file-tree__rows").evaluate((el) => el.getBoundingClientRect().height);
    expect(rowsHeight).toBe(11 * 22);

    await input(page).fill("");
    await expect(row(page, "big/file-000001.txt")).toBeVisible();
    const restored = await page.getByTestId("tree-scroller").evaluate((el) => el.scrollHeight);
    expect(restored).toBe((100_000 + 2) * 22);
  });
});

test.describe("画像(ライト・ダーク)", () => {
  for (const colorScheme of ["light", "dark"] as const) {
    test(`絞り込みの画像を撮る_${colorScheme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
      await open(page, ["src", "src/lib"]);
      await input(page).focus();
      await page.keyboard.type("ts");
      await expect.poll(() => rowPaths(page)).toEqual(["src", "src/lib", "src/lib/util.ts", "src/main.ts"]);
      await page.screenshot({ path: shotPath(`tree-filter-${colorScheme}`) });
    });
  }
});
