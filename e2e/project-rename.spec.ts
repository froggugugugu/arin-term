// プロジェクトの表示名の変更(T58a。FR-005)。
//
// カードの右クリックの「名前を変更…」でカードの位置に名前の入力欄を出し、Return で確定・Esc で取り消す。
// 前後の空白の除去・空ならフォルダ名に戻す・制御文字と長さの検査・state.json の customName は Rust
// (crates/arin-core/tests/workspace_projects.rs、src-tauri/tests/project_commands.rs)。偽の Rust 側は写しを送り返さないので、
// ここでは入力欄の出入りと、呼ばれたコマンドの引数と、Rust が返す写しを流したときの名前を見る。

import { expect, type Page, test } from "@playwright/test";

import type { AppSnapshot } from "../src/ipc/generated/AppSnapshot";
import {
  emitEvent,
  installTauriMock,
  projectsSnapshot,
  readCallArgs,
  readRecordedCalls,
  type SampleProject,
  setMockReply,
} from "./fixtures/tauriMock";

const APP: SampleProject = { id: "p-app", name: "app", color: "green" };
const LOG: SampleProject = { id: "p-log", name: "ribbitlog", color: "orange" };

async function open(page: Page, snapshot: AppSnapshot): Promise<void> {
  await installTauriMock(page, { get_app_snapshot: { ok: snapshot } });
  await page.goto("/");
  await expect
    .poll(async () => (await readRecordedCalls(page)).map((call) => call.command))
    .toContain("notify_app_ready");
}

const card = (page: Page, name: string) => page.getByTestId("project-card").filter({ hasText: name });
const nameInput = (page: Page) => page.getByTestId("project-name-input");

/** カードを右クリックして「名前を変更…」を選ぶ。 */
async function startRename(page: Page, name: string): Promise<void> {
  await card(page, name).click({ button: "right" });
  await page.getByRole("menu", { name }).getByRole("menuitem", { name: "名前を変更…" }).click();
  await expect(nameInput(page)).toBeFocused();
}

/** 表示名を替えた写し(Rust が返すもの)。 */
function renamed(snapshot: AppSnapshot, projectId: string, name: string): AppSnapshot {
  return { ...snapshot, projects: snapshot.projects.map((p) => (p.id === projectId ? { ...p, name } : p)) };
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

test.describe("プロジェクトの表示名の変更(T58a)", () => {
  test("名前を変更…で今の名前を全部選んだ入力欄が出て_return_で確定すると_rename_project_を呼ぶ", async ({ page }) => {
    const base = projectsSnapshot([APP, LOG]);
    await open(page, base);
    await startRename(page, "ribbitlog");

    // 今の名前が全部選ばれている(打つと置き換わる)。カードの行の高さは変わらない。
    await expect(nameInput(page)).toHaveValue("ribbitlog");
    expect(
      await nameInput(page).evaluate((el) => {
        const input = el as HTMLInputElement;
        return [input.selectionStart, input.selectionEnd];
      }),
    ).toEqual([0, "ribbitlog".length]);
    await expect(nameInput(page)).toHaveAccessibleName("プロジェクトの名前");

    await page.keyboard.type("お仕事");
    await page.keyboard.press("Enter");
    await expect.poll(() => readCallArgs(page, "rename_project")).toEqual([{ projectId: LOG.id, name: "お仕事" }]);
    await expect(nameInput(page)).toHaveCount(0);
    // 選択は変えない。フォーカスはカードへ戻る。
    expect(await readCallArgs(page, "select_project")).toEqual([]);
    await expect(card(page, "ribbitlog")).toBeFocused();

    // Rust が返した写しで名前が替わる。
    await emitEvent(page, "app-snapshot", renamed(base, LOG.id, "お仕事"));
    await expect(card(page, "お仕事")).toBeVisible();
  });

  test("空にして確定すると空の名前を送る(フォルダ名に戻すのは_rust)", async ({ page }) => {
    await open(page, projectsSnapshot([APP, LOG]));
    await startRename(page, "app");
    await nameInput(page).fill("");
    await page.keyboard.press("Enter");
    await expect.poll(() => readCallArgs(page, "rename_project")).toEqual([{ projectId: APP.id, name: "" }]);
  });

  test("esc_で取り消すと何も呼ばない_名前を変えずに確定しても呼ばない", async ({ page }) => {
    await open(page, projectsSnapshot([APP, LOG]));
    await startRename(page, "app");
    await page.keyboard.type("別の名前");
    await page.keyboard.press("Escape");
    await expect(nameInput(page)).toHaveCount(0);
    await expect(card(page, "app")).toBeFocused();

    await startRename(page, "app");
    await page.keyboard.press("Enter");
    await expect(nameInput(page)).toHaveCount(0);
    expect(await readCallArgs(page, "rename_project")).toEqual([]);
  });

  test("フォーカスが外れたら取り消す", async ({ page }) => {
    await open(page, projectsSnapshot([APP, LOG]));
    await startRename(page, "app");
    await page.keyboard.type("別の名前");
    await card(page, "ribbitlog").click();
    await expect(nameInput(page)).toHaveCount(0);
    expect(await readCallArgs(page, "rename_project")).toEqual([]);
  });

  test("変換中の_enter_では確定しない", async ({ page }) => {
    await open(page, projectsSnapshot([APP, LOG]));
    await startRename(page, "app");
    await nameInput(page).fill("おしごと");
    // IME の変換を確定する Enter(isComposing)。
    await nameInput(page).evaluate((el) =>
      el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", isComposing: true, bubbles: true, cancelable: true })),
    );
    await expect(nameInput(page)).toBeVisible();
    expect(await readCallArgs(page, "rename_project")).toEqual([]);
  });

  test("受け付けられなかった名前は理由を知らせに出す", async ({ page }) => {
    await open(page, projectsSnapshot([APP, LOG]));
    await setMockReply(page, "rename_project", { error: "名前は 100 文字までです" });
    await startRename(page, "app");
    await page.keyboard.type("x".repeat(101));
    await page.keyboard.press("Enter");
    await expect(page.getByText("名前を変えられませんでした: 名前は 100 文字までです")).toBeVisible();
  });
});

test.describe("画像(ライト・ダーク)", () => {
  for (const colorScheme of ["light", "dark"] as const) {
    test(`カードの名前の入力欄の画像を撮る_${colorScheme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
      await open(page, projectsSnapshot([APP, LOG, { id: "p-web", name: "web", color: "purple" }]));
      await startRename(page, "ribbitlog");
      await page.keyboard.type("お仕事");
      await page.screenshot({ path: shotPath(`project-rename-${colorScheme}`) });
    });
  }
});
