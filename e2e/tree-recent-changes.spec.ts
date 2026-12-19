// 最近変わった項目の目印(T59b。FR-038)。
//
// 変わった項目は Rust が tree-changed の paths に入れて送る(crates/arin-core/src/tree/changes.rs)。偽の Rust 側の
// tree-changed を流し、画面が行の右端に目印を出し、30 秒で消し、閉じたフォルダの中の変更をそのフォルダに付けることを見る。
// 時間は Playwright の時計(page.clock)で進める。マウスを使わない(開いた状態は保存した展開状態の復元で作る)。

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
} from "./fixtures/tauriMock";

const APP: SampleProject = { id: "p-app", name: "app", color: "green", displayPath: "~/dev/app" };

type Entries = ReadonlyArray<readonly [string, EntryKind]>;
const ROOT: Entries = [
  ["docs", "directory"],
  ["src", "directory"],
  ["README.md", "file"],
];
const SRC: Entries = [
  ["lib", "directory"],
  ["main.ts", "file"],
  ["b.ts", "file"],
];

const CHANGED_NAME = "最近変更";

/** 保存した展開状態 expanded で画面を開き、準備完了まで待つ。 */
async function open(page: Page, expanded: readonly string[]): Promise<void> {
  await page.clock.install();
  await installTauriMock(
    page,
    { get_app_snapshot: { ok: projectsSnapshot([APP]) }, get_tree_expanded: { ok: [...expanded] } },
    {
      [listingKey(APP.id, "")]: listed(ROOT),
      [listingKey(APP.id, "src")]: listed(SRC),
      [listingKey(APP.id, "src/lib")]: listed([["util.ts", "file"]]),
    },
  );
  await page.goto("/");
  await expect
    .poll(async () => (await readRecordedCalls(page)).map((call) => call.command))
    .toContain("notify_app_ready");
  await expect(row(page, "README.md")).toBeVisible();
}

const row = (page: Page, path: string) => page.locator(`[data-testid="tree-row"][data-path="${path}"]`);
const marks = (page: Page) => page.getByTestId("tree-row-changed");

async function markedPaths(page: Page): Promise<string[]> {
  return page
    .locator('[data-testid="tree-row"]:has([data-testid="tree-row-changed"])')
    .evaluateAll((els) => els.map((el) => el.getAttribute("data-path") ?? ""));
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

test.describe("最近変わった項目の目印(T59b)", () => {
  test("開いたフォルダの中の変更は項目に付き_30_秒で消える", async ({ page }) => {
    await open(page, ["src"]);
    await expect(row(page, "src/b.ts")).toBeVisible();
    await expect(marks(page)).toHaveCount(0);

    await emitEvent(page, "tree-changed", { projectId: APP.id, dirs: ["src"], paths: ["src/b.ts"], fullReload: false });
    await expect.poll(() => markedPaths(page)).toEqual(["src/b.ts"]);
    // 色だけに頼らない: 読み上げの名前がある。
    await expect(row(page, "src/b.ts").getByRole("img", { name: CHANGED_NAME })).toBeVisible();

    await page.clock.fastForward(29_000);
    await expect.poll(() => markedPaths(page)).toEqual(["src/b.ts"]);
    await page.clock.fastForward(1_500);
    await expect(marks(page)).toHaveCount(0);
  });

  test("閉じたフォルダの中の変更はそのフォルダに付く", async ({ page }) => {
    await open(page, []);
    await expect(row(page, "src/b.ts")).toHaveCount(0);

    await emitEvent(page, "tree-changed", {
      projectId: APP.id,
      dirs: ["src", "src/lib"],
      paths: ["src/lib/util.ts", "src/main.ts"],
      fullReload: false,
    });
    await expect.poll(() => markedPaths(page)).toEqual(["src"]);
  });

  test("全部読み直しの印では付けない", async ({ page }) => {
    await open(page, ["src"]);
    await emitEvent(page, "tree-changed", { projectId: APP.id, dirs: [], paths: [], fullReload: true });
    await expect.poll(async () => (await readCallArgs(page, "list_directory")).length).toBeGreaterThanOrEqual(4);
    await expect(marks(page)).toHaveCount(0);
  });
});

test.describe("画像(ライト・ダーク)", () => {
  for (const colorScheme of ["light", "dark"] as const) {
    test(`ツリーの目印の画像を撮る_${colorScheme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
      await open(page, ["src"]);
      await expect(row(page, "src/b.ts")).toBeVisible();
      await emitEvent(page, "tree-changed", {
        projectId: APP.id,
        dirs: ["", "src", "docs"],
        paths: ["README.md", "src/b.ts", "docs/guide.md"],
        fullReload: false,
      });
      await expect.poll(() => markedPaths(page)).toEqual(["docs", "src/b.ts", "README.md"]);
      await page.screenshot({ path: shotPath(`recent-changes-${colorScheme}`) });
    });
  }
});
