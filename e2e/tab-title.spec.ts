// タブ名(FR-046): 前面のプロセス名(T57c)。
//
// 前面のプロセス名は Rust の見回りが調べて写しの processName に載せる(src-tauri/src/status_patrol.rs)。
// 偽の Rust 側は写しを送り返さないので、Rust が返す写しをテストで作って流し、タブとタイルの名前が替わることだけを見る。
// マウスを使わない(写しを流して表示を見るだけ)。

import { expect, type Page, test } from "@playwright/test";

import type { AppSnapshot } from "../src/ipc/generated/AppSnapshot";
import {
  emitEvent,
  installTauriMock,
  projectsSnapshot,
  readCallArgs,
  readRecordedCalls,
  type SampleProject,
  withTileDisplay,
} from "./fixtures/tauriMock";

const APP: SampleProject = { id: "p-app", name: "app", color: "green", tabs: ["ターミナル 1", "ターミナル 2"] };

async function open(page: Page, snapshot: AppSnapshot): Promise<void> {
  await installTauriMock(page, { get_app_snapshot: { ok: snapshot } });
  await page.goto("/");
  await expect
    .poll(async () => (await readRecordedCalls(page)).map((call) => call.command))
    .toContain("notify_app_ready");
  await expect(page.getByTestId("terminal-host").first().locator(".xterm-screen")).toBeVisible();
}

/** 指定のターミナルに前面のプロセス名を入れた写し(載せないものは null)。 */
function withProcessNames(snapshot: AppSnapshot, names: Readonly<Record<string, string>>): AppSnapshot {
  return {
    ...snapshot,
    terminals: snapshot.terminals.map((t) => ({ ...t, processName: names[t.id] ?? null, running: t.id in names })),
  };
}

const tabLabels = (page: Page) => page.locator(".tab-bar__label").allTextContents();

test.afterEach(async ({ page }) => {
  const reported = await readCallArgs(page, "report_frontend_error");
  expect(reported.map((r) => r.message), "画面の失敗が Rust へ報告された").toEqual([]);
});

test.describe("前面のプロセス名(T57c)", () => {
  test("前面がシェル以外になるとタブ名がプロセス名になり_シェルに戻るとターミナル_N", async ({ page }) => {
    const base = projectsSnapshot([APP]);
    await open(page, base);
    await expect.poll(() => tabLabels(page)).toEqual(["ターミナル 1", "ターミナル 2"]);

    await emitEvent(page, "app-snapshot", withProcessNames(base, { "p-app-t2": "vim" }));
    await expect.poll(() => tabLabels(page)).toEqual(["ターミナル 1", "vim"]);
    await expect(page.getByRole("button", { name: "「vim」を閉じる" })).toHaveCount(1);

    await emitEvent(page, "app-snapshot", base);
    await expect.poll(() => tabLabels(page)).toEqual(["ターミナル 1", "ターミナル 2"]);
  });

  test("HTML の形の名前も文字のまま出す", async ({ page }) => {
    const base = projectsSnapshot([APP]);
    await open(page, base);
    await emitEvent(page, "app-snapshot", withProcessNames(base, { "p-app-t1": "<b>x</b>" }));
    await expect.poll(() => tabLabels(page)).toEqual(["<b>x</b>", "ターミナル 2"]);
    await expect(page.locator(".tab-bar__label b")).toHaveCount(0);
  });

  test("タイルの見出しもプロセス名になる", async ({ page }) => {
    const base = withTileDisplay(projectsSnapshot([APP]));
    await open(page, base);
    await expect.poll(() => page.getByTestId("tile-title").allTextContents()).toEqual([
      expect.stringContaining("app: ターミナル 1"),
      expect.stringContaining("app: ターミナル 2"),
    ]);

    await emitEvent(page, "app-snapshot", withProcessNames(base, { "p-app-t1": "node" }));
    await expect(page.getByTestId("tile-title").first()).toContainText("app: node");
  });
});
