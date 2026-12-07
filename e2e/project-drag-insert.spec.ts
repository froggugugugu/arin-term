// プロジェクトのカードをターミナルへドラッグして、ルートのパスを挿入する(ADR-023)。
//
// カードのドラッグは並べ替え(ADR-019。src/ui/shell/useReorderDrag.ts)と同じ pointer のイベントで、ポインタがターミナルの
// 置き場所の上にあるあいだだけ挿入に切り替わる。挿入する文字列(ルートの絶対パス)は Rust が作るので、ここでは呼ばれた
// コマンドと引数・強調・写し・フォーカスを見る(文字列は src-tauri/tests/desktop_commands.rs)。

import { expect, type Locator, type Page, test } from "@playwright/test";

import type { AppSnapshot } from "../src/ipc/generated/AppSnapshot";
import {
  installTauriMock,
  projectsSnapshot,
  readCallArgs,
  readRecordedCalls,
  type SampleProject,
  setMockReply,
  withTileDisplay,
} from "./fixtures/tauriMock";

const APP: SampleProject = { id: "p-app", name: "app", color: "green" };
const LOG: SampleProject = { id: "p-log", name: "ribbitlog", color: "orange" };
const WEB: SampleProject = { id: "p-web", name: "web", color: "purple" };
const GONE: SampleProject = { id: "p-gone", name: "gone", color: "red", missing: true };

async function open(page: Page, snapshot: AppSnapshot): Promise<void> {
  await installTauriMock(page, { get_app_snapshot: { ok: snapshot } });
  await page.goto("/");
  await expect
    .poll(async () => (await readRecordedCalls(page)).map((call) => call.command))
    .toContain("notify_app_ready");
  await expect(page.getByTestId("terminal-host").first().locator(".xterm-screen")).toBeVisible();
}

async function center(locator: Locator): Promise<{ x: number; y: number }> {
  const b = await locator.boundingBox();
  if (b === null) throw new Error("要素の位置と大きさが取れない");
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}

/** source を押して、target の真ん中まで少しずつ動かす(離さない)。 */
async function dragOver(page: Page, source: Locator, target: Locator): Promise<void> {
  const from = await center(source);
  const to = await center(target);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 8 });
}

const cards = (page: Page) => page.getByTestId("project-card");
const card = (page: Page, name: string) => cards(page).filter({ hasText: name });
const cardItem = (page: Page, id: string) => page.locator(`.card-list__item[data-reorder-id="${id}"]`);
const terminalHost = (page: Page) => page.getByTestId("terminal-host");
const ghost = (page: Page) => page.getByTestId("project-drag-ghost");
const dropActive = (page: Page) => page.locator('[data-drop-active="true"]');
const dragMarks = (page: Page) =>
  page.locator("[data-reorder-shift], [data-reorder-dragging], [data-reorder-outside], [data-drop-active]");

/** 挿入・並べ替え・選択・ターミナルへの書き込みのコマンドの名前を、届いた順に返す。 */
async function dragCommands(page: Page): Promise<string[]> {
  const ops = new Set([
    "insert_project_path",
    "insert_entry_path",
    "move_project",
    "select_project",
    "write_terminal",
    "write_terminal_bytes",
  ]);
  return (await readRecordedCalls(page)).map((call) => call.command).filter((command) => ops.has(command));
}

function shotPath(name: string): string {
  const configFile = test.info().config.configFile;
  if (configFile === undefined) throw new Error("Playwright の設定ファイルの場所が分からない");
  return `${configFile.slice(0, configFile.lastIndexOf("/"))}/testreport/e2e/project-drag/${name}.png`;
}

test.afterEach(async ({ page }) => {
  const reported = await readCallArgs(page, "report_frontend_error");
  expect(reported.map((r) => r.message), "画面の失敗が Rust へ報告された").toEqual([]);
});

test.describe("カードをターミナルへドラッグ(ADR-023)", () => {
  test("別のプロジェクトのカードをターミナルへ落とすと_insert_project_path_を送りターミナルにフォーカスが移る", async ({
    page,
  }) => {
    await open(page, projectsSnapshot([APP, LOG, WEB]));

    await dragOver(page, card(page, "ribbitlog"), terminalHost(page).locator(".xterm-screen"));
    // ターミナルの上: 置き場所を強調し、カーソルに写しが付く。カードは元の場所に戻り、並びはずれない。
    await expect(terminalHost(page)).toHaveAttribute("data-drop-active", "true");
    await expect(ghost(page)).toHaveText("ribbitlog");
    await expect(cardItem(page, LOG.id)).toHaveAttribute("data-reorder-outside", "true");
    await expect(page.locator("[data-reorder-shift]")).toHaveCount(0);
    await page.mouse.up();

    await expect
      .poll(() => readCallArgs(page, "insert_project_path"))
      .toEqual([{ projectId: LOG.id, terminalId: "p-app-t1" }]);
    // 並べ替えも選択もしない。画面からターミナルへは何も書かない(文字列は Rust が作って書く)。
    expect(await dragCommands(page)).toEqual(["insert_project_path"]);
    await expect(page.locator(".xterm-helper-textarea")).toBeFocused();
    await expect(ghost(page)).toHaveCount(0);
    await expect(dragMarks(page)).toHaveCount(0);
    await expect(cards(page)).toHaveText(["app", "ribbitlog", "web"]);
  });

  test("プロジェクトが 1 つだけでも自分のカードをターミナルへ落とせる", async ({ page }) => {
    await open(page, projectsSnapshot([APP]));

    await dragOver(page, card(page, "app"), terminalHost(page));
    await expect(ghost(page)).toHaveText("app");
    await page.mouse.up();

    await expect
      .poll(() => readCallArgs(page, "insert_project_path"))
      .toEqual([{ projectId: APP.id, terminalId: "p-app-t1" }]);
    expect(await dragCommands(page)).toEqual(["insert_project_path"]);
  });

  test("ターミナルの上から一覧へ戻すと並べ替えに戻る", async ({ page }) => {
    await open(page, projectsSnapshot([APP, LOG, WEB]));

    await dragOver(page, card(page, "app"), terminalHost(page));
    await expect(ghost(page)).toBeVisible();
    const last = await cardItem(page, WEB.id).boundingBox();
    if (last === null) throw new Error("カードが無い");
    await page.mouse.move(last.x + last.width / 2, last.y + last.height - 2, { steps: 8 });
    // 一覧の上: 強調と写しが消え、掴んだカードがまた浮いて、あいだのカードが滑る。
    await expect(ghost(page)).toHaveCount(0);
    await expect(dropActive(page)).toHaveCount(0);
    await expect(cardItem(page, APP.id)).not.toHaveAttribute("data-reorder-outside");
    await expect(cardItem(page, WEB.id)).toHaveAttribute("data-reorder-shift", "-1");
    await page.mouse.up();

    await expect.poll(() => readCallArgs(page, "move_project")).toEqual([{ projectId: APP.id, toIndex: 2 }]);
    expect(await dragCommands(page)).toEqual(["move_project"]);
  });

  test("Esc で取り消すと何も送らない", async ({ page }) => {
    await open(page, projectsSnapshot([APP, LOG]));

    await dragOver(page, card(page, "ribbitlog"), terminalHost(page));
    await expect(ghost(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(ghost(page)).toHaveCount(0);
    await expect(dragMarks(page)).toHaveCount(0);
    await page.mouse.up();

    expect(await dragCommands(page)).toEqual([]);
  });

  test("見つからないプロジェクトのカードはターミナルに落とせない", async ({ page }) => {
    await open(page, projectsSnapshot([APP, GONE]));

    await dragOver(page, card(page, "gone"), terminalHost(page));
    await expect(cardItem(page, GONE.id)).toHaveAttribute("data-reorder-dragging", "true");
    await expect(dropActive(page)).toHaveCount(0);
    await expect(ghost(page)).toHaveCount(0);
    await page.mouse.up();

    expect(await dragCommands(page)).toEqual([]);
  });

  test("書けなかったときは理由を知らせに出す", async ({ page }) => {
    await open(page, projectsSnapshot([APP, LOG]));
    await setMockReply(page, "insert_project_path", {
      ok: { kind: "failed", message: "挿入先のターミナルが動いていません" },
    });

    await dragOver(page, card(page, "ribbitlog"), terminalHost(page));
    await page.mouse.up();

    await expect(page.getByText("挿入先のターミナルが動いていません")).toBeVisible();
  });

  test("タイル表示では落としたタイルのターミナルへ挿入し、そのタイルをフォーカス中にする", async ({ page }) => {
    await open(page, withTileDisplay(projectsSnapshot([APP, LOG])));
    const target = page.locator('[data-testid="terminal-host"][data-terminal-id="p-log-t1"]');
    await expect(target.locator(".xterm-screen")).toBeVisible();

    await dragOver(page, card(page, "app"), target);
    await expect(dropActive(page)).toHaveCount(1);
    await expect(dropActive(page)).toHaveAttribute("data-terminal-id", "p-log-t1");
    await page.mouse.up();

    await expect
      .poll(() => readCallArgs(page, "insert_project_path"))
      .toEqual([{ projectId: APP.id, terminalId: "p-log-t1" }]);
    await expect.poll(() => readCallArgs(page, "focus_terminal")).toEqual([{ terminalId: "p-log-t1" }]);
  });

  for (const scheme of ["light", "dark"] as const) {
    test(`ドラッグ中の見た目(${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
      await open(page, projectsSnapshot([APP, LOG, WEB]));

      await dragOver(page, card(page, "ribbitlog"), terminalHost(page));
      await expect(ghost(page)).toBeVisible();
      await page.screenshot({ path: shotPath(`card-to-terminal-${scheme}`) });
      await page.mouse.up();
    });
  }
});
