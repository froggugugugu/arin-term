import { describe, expect, it } from "vitest";

import { createIpc } from "../ipc/client";
import type { DirListing } from "../ipc/generated/DirListing";
import type { ProjectCardSnapshot } from "../ipc/generated/ProjectCardSnapshot";
import { createFakeIpc, type Deferred, deferred, sampleSnapshot } from "../test/fakeIpc";
import { createAppStore } from "./appStore";
import { activeRecentRows, activeTreeModel, activeTreeRows } from "./selectors";
import { createTreeController, createTreeStore } from "./treeStore";
import { createUiStore } from "./uiStore";

const dir = (name: string) => ({ name, kind: "directory" as const });
const file = (name: string) => ({ name, kind: "file" as const });
const listed = (...entries: ReturnType<typeof dir | typeof file>[]): DirListing => ({ kind: "listed", entries });

function project(id: string, overrides: Partial<ProjectCardSnapshot> = {}): ProjectCardSnapshot {
  return {
    id,
    name: id,
    color: "blue",
    displayPath: `~/dev/${id}`,
    missing: false,
    showHidden: false,
    terminalIds: [],
    activeTerminalId: null,
    editorIds: [],
    shownEditorId: null,
    branch: null,
    ...overrides,
  };
}

/** 遅れて届いた応答の処理を済ませる。 */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

/**
 * 偽の通信の list_directory は fs の中身を返す(キーは「プロジェクト:パス」)。
 * hold に入れたキーは、テストが解決するまで応答を止める。
 */
function setup(saved: Record<string, string[] | Deferred<string[]>> = {}) {
  const fs = new Map<string, DirListing>();
  const held = new Map<string, Deferred<DirListing>[]>();
  const holdKeys = new Set<string>();
  /** 展開状態を送る予約(手で流す)。 */
  const saveRuns: Array<() => void> = [];
  /** 偽の時計と、目印が消える時刻のタイマー(手で進める)。 */
  const clock = { now: 0 };
  const timers: Array<{ at: number; run: () => void }> = [];
  const fake = createFakeIpc({
    get_tree_expanded: ({ projectId }) => {
      const value = saved[projectId] ?? [];
      return Array.isArray(value) ? value : value.promise;
    },
    list_directory: ({ projectId, path }) => {
      const key = `${projectId}:${path}`;
      if (holdKeys.has(key)) {
        const d = deferred<DirListing>();
        held.set(key, [...(held.get(key) ?? []), d]);
        return d.promise;
      }
      return fs.get(key) ?? { kind: "notFound" };
    },
  });
  const app = createAppStore();
  const ui = createUiStore();
  const tree = createTreeStore();
  const errors: string[] = [];
  const controller = createTreeController({
    ipc: createIpc(fake.transport),
    tree,
    app,
    ui,
    reportError: (m) => errors.push(m),
    scheduleSave: (run) => {
      saveRuns.push(run);
      return () => {
        const index = saveRuns.indexOf(run);
        if (index >= 0) saveRuns.splice(index, 1);
      };
    },
    now: () => clock.now,
    scheduleExpiry: (run, delay) => {
      const timer = { at: clock.now + delay, run };
      timers.push(timer);
      return () => {
        const index = timers.indexOf(timer);
        if (index >= 0) timers.splice(index, 1);
      };
    },
  });
  /** 時計を進め、時刻の来たタイマーを流す。 */
  const advance = (ms: number) => {
    clock.now += ms;
    for (const timer of timers.filter((x) => x.at <= clock.now)) {
      timers.splice(timers.indexOf(timer), 1);
      timer.run();
    }
  };
  const marked = () => [...activeRecentRows(tree.getState())].sort();
  const flushSaves = () => {
    for (const run of saveRuns.splice(0)) run();
  };
  const saveCalls = () =>
    fake.calls.filter((c) => c.command === "set_tree_expanded").map((c) => c.args as { projectId: string; paths: string[] });
  const show = (selected: string | null, projects: ProjectCardSnapshot[] = [project("p1"), project("p2")]) =>
    app.getState().replaceSnapshot(sampleSnapshot({ projects, selectedProjectId: selected }));
  const listCalls = () =>
    fake.calls.filter((c) => c.command === "list_directory").map((c) => c.args as { projectId: string; path: string });
  const rowPaths = () => activeTreeRows(tree.getState()).map((r) => r.path);
  return {
    fs,
    held,
    holdKeys,
    fake,
    app,
    ui,
    tree,
    errors,
    controller,
    show,
    listCalls,
    rowPaths,
    flushSaves,
    saveCalls,
    advance,
    marked,
    timers,
  };
}

describe("treeStore(ツリーの読み込みと保留)", () => {
  it("選択したプロジェクトのルートを読み込む", async () => {
    const t = setup();
    t.fs.set("p1:", listed(dir("src"), file("README.md")));

    t.show("p1");
    await settle();

    expect(t.listCalls()).toEqual([{ projectId: "p1", path: "" }]);
    expect(t.tree.getState().activeProjectId).toBe("p1");
    expect(t.rowPaths()).toEqual(["src", "README.md"]);
  });

  it("展開でフォルダの中身を求め届いたら行が増える", async () => {
    const t = setup();
    t.fs.set("p1:", listed(dir("src"), file("README.md")));
    t.fs.set("p1:src", listed(file("a.ts"), file("b.ts")));
    t.show("p1");
    await settle();

    t.controller.expand("src");
    expect(activeTreeModel(t.tree.getState())?.loading.has("src")).toBe(true);
    await settle();

    expect(t.listCalls()).toEqual([
      { projectId: "p1", path: "" },
      { projectId: "p1", path: "src" },
    ]);
    expect(t.rowPaths()).toEqual(["src", "src/a.ts", "src/b.ts", "README.md"]);
  });

  it("tree-changed_で読み込み済みのフォルダを読み直す", async () => {
    const t = setup();
    t.fs.set("p1:", listed(dir("src")));
    t.fs.set("p1:src", listed(file("a.ts")));
    t.show("p1");
    await settle();
    t.controller.expand("src");
    await settle();
    t.fs.set("p1:src", listed(file("a.ts"), file("new.txt")));

    // 未読込の docs の変更は無視し、読み込み済みの src だけを読み直す。
    t.controller.handleTreeChange({ projectId: "p1", dirs: ["src", "docs"], paths: [], fullReload: false });
    await settle();

    expect(t.listCalls().slice(2)).toEqual([{ projectId: "p1", path: "src" }]);
    expect(t.rowPaths()).toEqual(["src", "src/a.ts", "src/new.txt"]);
  });

  it("全部読み直しの印で読み込み済みのフォルダをすべて読み直す", async () => {
    const t = setup();
    t.fs.set("p1:", listed(dir("src")));
    t.fs.set("p1:src", listed(file("a.ts")));
    t.show("p1");
    await settle();
    t.controller.expand("src");
    await settle();

    t.controller.handleTreeChange({ projectId: "p1", dirs: [], paths: [], fullReload: true });
    await settle();

    expect(t.listCalls().slice(2).map((c) => c.path)).toEqual(["", "src"]);
  });

  it("選択中でないプロジェクトの_tree-changed_は受けない", async () => {
    const t = setup();
    t.fs.set("p1:", listed(file("a.ts")));
    t.show("p1");
    await settle();

    t.controller.handleTreeChange({ projectId: "p2", dirs: [""], paths: [], fullReload: true });
    await settle();

    expect(t.listCalls()).toHaveLength(1);
  });

  it("保留中は読み直さず解けたらまとめて読み直す", async () => {
    const t = setup();
    t.fs.set("p1:", listed(dir("src"), dir("docs")));
    t.fs.set("p1:src", listed(file("a.ts")));
    t.fs.set("p1:docs", listed(file("b.md")));
    t.show("p1");
    await settle();
    t.controller.expand("src");
    t.controller.expand("docs");
    await settle();
    const before = t.listCalls().length;

    // メニューと名前の入力を開くと保留になる(FR-037)。
    t.ui.getState().openTreeMenu("p1", { kind: "blank" }, { x: 0, y: 0 });
    t.ui.getState().startInlineEdit({ mode: "rename", projectId: "p1", path: "src/a.ts" });
    expect([...t.tree.getState().gate.holds].sort()).toEqual(["contextMenu", "nameInput"]);
    t.fs.set("p1:src", listed(file("a.ts"), file("c.ts")));
    t.controller.handleTreeChange({ projectId: "p1", dirs: ["src"], paths: [], fullReload: false });
    t.controller.handleTreeChange({ projectId: "p1", dirs: ["docs", "src"], paths: [], fullReload: false });
    await settle();
    expect(t.listCalls()).toHaveLength(before);
    expect(t.rowPaths()).not.toContain("src/c.ts");

    // 理由が 1 つ残っているあいだはまだ読まない。
    t.ui.getState().closeTreeMenu();
    await settle();
    expect(t.listCalls()).toHaveLength(before);

    // すべて解けたら、積んだフォルダを重なりなしでまとめて読む。
    t.ui.getState().closeInlineEdit();
    await settle();
    expect(t.listCalls().slice(before).map((c) => c.path)).toEqual(["src", "docs"]);
    expect(t.rowPaths()).toContain("src/c.ts");
  });

  it("確認ダイアログとドラッグの間も保留する", () => {
    const t = setup();
    t.ui.getState().openTreeConflict({ request: { op: "paste", projectId: "p1", destDir: "" }, name: "a.ts", total: 1 });
    t.ui.getState().setTreeDragging(true);

    expect([...t.tree.getState().gate.holds].sort()).toEqual(["dialog", "drag"]);

    t.ui.getState().closeTreeConflict();
    t.ui.getState().openMoveConfirmation({ projectId: "p1", sources: ["a"], destDir: "b" });
    t.ui.getState().setTreeDragging(false);
    expect([...t.tree.getState().gate.holds]).toEqual(["dialog"]);
  });

  it("プロジェクトを切り替えて戻ると読み込み済みのツリーを保ち読み直す", async () => {
    const t = setup();
    t.fs.set("p1:", listed(dir("src")));
    t.fs.set("p1:src", listed(file("a.ts")));
    t.fs.set("p2:", listed(file("other.txt")));
    t.show("p1");
    await settle();
    t.controller.expand("src");
    t.controller.select("src/a.ts");
    await settle();

    t.show("p2");
    await settle();
    expect(t.rowPaths()).toEqual(["other.txt"]);

    const before = t.listCalls().length;
    t.show("p1");
    // 戻った直後から、前の展開と選択のまま行が出る。
    expect(t.rowPaths()).toEqual(["src", "src/a.ts"]);
    expect(activeTreeModel(t.tree.getState())?.selected).toBe("src/a.ts");
    await settle();
    expect(t.listCalls().slice(before)).toEqual([
      { projectId: "p1", path: "" },
      { projectId: "p1", path: "src" },
    ]);
  });

  it("切り替えたあとに届いた前のプロジェクトの応答は捨てる", async () => {
    const t = setup();
    t.fs.set("p2:", listed(file("other.txt")));
    t.holdKeys.add("p1:");
    t.show("p1");
    await settle();

    t.show("p2");
    await settle();
    t.held.get("p1:")?.[0]?.resolve(listed(file("late.txt")));
    await settle();

    expect(t.tree.getState().trees.get("p1")?.listings.size).toBe(0);
    expect(t.rowPaths()).toEqual(["other.txt"]);
  });

  it("戻ったときは読み込み中だったフォルダも求め直し_前の応答は捨てる", async () => {
    const t = setup();
    t.holdKeys.add("p1:");
    t.fs.set("p2:", listed());
    t.show("p1");
    await settle();
    t.show("p2");
    t.show("p1");
    await settle();

    const [first, second] = t.held.get("p1:") ?? [];
    second?.resolve(listed(file("new.txt")));
    await settle();
    first?.resolve(listed(file("old.txt")));
    await settle();

    expect(t.rowPaths()).toEqual(["new.txt"]);
  });

  it("同じフォルダを求め直したら古い要求の応答は捨てる", async () => {
    const t = setup();
    t.fs.set("p1:", listed(dir("src")));
    t.show("p1");
    await settle();
    t.holdKeys.add("p1:");
    t.controller.handleTreeChange({ projectId: "p1", dirs: [""], paths: [], fullReload: false });
    t.controller.handleTreeChange({ projectId: "p1", dirs: [""], paths: [], fullReload: false });
    const [older, newer] = t.held.get("p1:") ?? [];

    newer?.resolve(listed(dir("src"), file("b.ts")));
    await settle();
    older?.resolve(listed(file("stale.ts")));
    await settle();

    expect(t.rowPaths()).toEqual(["src", "b.ts"]);
  });

  it("見つからない_フォルダでない_ルートの外と返ったフォルダは忘れる", async () => {
    const t = setup();
    t.fs.set("p1:", listed(dir("a"), dir("b"), dir("c")));
    t.fs.set("p1:a", { kind: "notFound" });
    t.fs.set("p1:b", { kind: "notADirectory" });
    t.fs.set("p1:c", { kind: "outsideRoot" });
    t.show("p1");
    await settle();

    t.controller.expand("a");
    t.controller.expand("b");
    t.controller.expand("c");
    await settle();

    const model = activeTreeModel(t.tree.getState());
    expect([...(model?.expanded ?? [])]).toEqual([]);
    expect([...(model?.loading ?? [])]).toEqual([]);
  });

  it("見つからないプロジェクトはツリーを出さず読み込まない", async () => {
    const t = setup();

    t.show("p1", [project("p1", { missing: true })]);
    await settle();
    expect(t.tree.getState().activeProjectId).toBeNull();
    expect(t.listCalls()).toEqual([]);

    // 見つかったら読み込む。
    t.fs.set("p1:", listed(file("a.ts")));
    t.show("p1", [project("p1")]);
    await settle();
    expect(t.rowPaths()).toEqual(["a.ts"]);
  });

  it("写しから消えたプロジェクトのツリーを忘れる", async () => {
    const t = setup();
    t.fs.set("p1:", listed(file("a.ts")));
    t.fs.set("p2:", listed());
    t.show("p1");
    await settle();
    t.show("p2");

    t.show("p2", [project("p2")]);

    expect([...t.tree.getState().trees.keys()]).toEqual(["p2"]);
  });

  it("中身の問い合わせが失敗したら報告し読み込み中の印を外す", async () => {
    const t = setup();
    t.fs.set("p1:", listed(dir("src")));
    t.show("p1");
    await settle();
    t.holdKeys.add("p1:src");

    t.controller.expand("src");
    t.held.get("p1:src")?.[0]?.reject("読めない");
    await settle();

    expect(t.errors).toEqual(["フォルダの中身を読めなかった: 読めない"]);
    expect(activeTreeModel(t.tree.getState())?.loading.has("src")).toBe(false);
  });

  it("開いたフォルダの中身を読めなければ_知らせを出してフォルダを閉じる", async () => {
    const t = setup();
    t.fs.set("p1:", listed(dir("secret")));
    t.show("p1");
    await settle();
    t.holdKeys.add("p1:secret");

    t.controller.expand("secret");
    expect(activeTreeModel(t.tree.getState())?.expanded.has("secret")).toBe(true);
    t.held.get("p1:secret")?.[0]?.reject("権限がありません");
    await settle();

    const model = activeTreeModel(t.tree.getState());
    expect(model?.expanded.has("secret")).toBe(false);
    expect(model?.loading.has("secret")).toBe(false);
    expect(t.ui.getState().treeNotice?.message).toBe("フォルダを読めませんでした");
    // 診断への報告は今までどおり。
    expect(t.errors).toEqual(["フォルダの中身を読めなかった: 権限がありません"]);
  });

  it("前のプロジェクトのツリーの知らせは_別のプロジェクトに替えると消える", async () => {
    const t = setup();
    t.fs.set("p1:", listed(dir("secret")));
    t.show("p1");
    await settle();
    t.holdKeys.add("p1:secret");
    t.controller.expand("secret");
    t.held.get("p1:secret")?.[0]?.reject("権限がありません");
    await settle();
    expect(t.ui.getState().treeNotice).toMatchObject({ message: "フォルダを読めませんでした", projectId: "p1" });

    t.show("p2");

    expect(t.ui.getState().treeNotice).toBeNull();
  });

  it("隠しファイル表示の切替で読み直すと_切替の前に求めた応答は捨てる", async () => {
    const t = setup();
    t.fs.set("p1:", listed(file("a.ts")));
    t.show("p1");
    await settle();
    t.holdKeys.add("p1:");
    t.controller.handleTreeChange({ projectId: "p1", dirs: [""], paths: [], fullReload: false });
    const [beforeToggle] = t.held.get("p1:") ?? [];

    t.controller.reloadAll("p1");
    const [, afterToggle] = t.held.get("p1:") ?? [];
    beforeToggle?.resolve(listed(file("a.ts")));
    await settle();
    afterToggle?.resolve(listed(file(".env"), file("a.ts")));
    await settle();

    expect(t.rowPaths()).toEqual([".env", "a.ts"]);
  });

  it("選んでいた項目が読み直しで消えたら選択を外す", async () => {
    const t = setup();
    t.fs.set("p1:", listed(file("a.ts"), file("b.ts")));
    t.show("p1");
    await settle();
    t.controller.select("a.ts");
    t.fs.set("p1:", listed(file("b.ts")));

    t.controller.handleTreeChange({ projectId: "p1", dirs: [""], paths: [], fullReload: false });
    await settle();

    expect(activeTreeModel(t.tree.getState())?.selected).toBeNull();
  });

  it("プロジェクトを切り替えると積んだフォルダを捨てる", async () => {
    const t = setup();
    t.fs.set("p1:", listed(file("a.ts")));
    t.fs.set("p2:", listed());
    t.show("p1");
    await settle();
    t.ui.getState().openTreeMenu("p1", { kind: "blank" }, { x: 0, y: 0 });
    t.controller.handleTreeChange({ projectId: "p1", dirs: [""], paths: [], fullReload: false });
    expect(t.tree.getState().gate.pending).toEqual([""]);

    t.show("p2");

    expect(t.tree.getState().gate.pending).toEqual([]);
  });

  /** p1 のツリーに、表示だけの状態(メニュー・入力・確認・ドラッグ・フォーカス)をすべて立てる。 */
  const openEverything = (t: ReturnType<typeof setup>, projectId = "p1") => {
    const s = t.ui.getState();
    s.openTreeMenu(projectId, { kind: "blank" }, { x: 0, y: 0 });
    s.startInlineEdit({ mode: "rename", projectId, path: "a.ts" });
    s.openTreeConflict({ request: { op: "paste", projectId, destDir: "" }, name: "a.ts", total: 1 });
    s.openMoveConfirmation({ projectId, sources: ["a.ts"], destDir: "src" });
    s.setTreeDragging(true);
    s.setTreeFocused(true);
  };
  const leftovers = (t: ReturnType<typeof setup>) => {
    const s = t.ui.getState();
    return {
      treeMenu: s.treeMenu,
      inlineEdit: s.inlineEdit,
      treeConflict: s.treeConflict,
      moveConfirmation: s.moveConfirmation,
      treeDragging: s.treeDragging,
      treeFocused: s.treeFocused,
    };
  };
  const NOTHING_LEFT = {
    treeMenu: null,
    inlineEdit: null,
    treeConflict: null,
    moveConfirmation: null,
    treeDragging: false,
    treeFocused: false,
  };

  it("表示中のプロジェクトが見つからなくなると_そのツリーの表示だけの状態を消し_保留を解く", async () => {
    const t = setup();
    t.fs.set("p1:", listed(file("a.ts")));
    t.show("p1");
    await settle();
    openEverything(t);
    expect([...t.tree.getState().gate.holds].sort()).toEqual(["contextMenu", "dialog", "drag", "nameInput"]);

    t.show("p1", [project("p1", { missing: true }), project("p2")]);

    expect(leftovers(t)).toEqual(NOTHING_LEFT);
    expect([...t.tree.getState().gate.holds]).toEqual([]);
  });

  it("選択中のプロジェクトが変わると_前のプロジェクトの表示だけの状態を消す", async () => {
    const t = setup();
    t.fs.set("p1:", listed(file("a.ts")));
    t.fs.set("p2:", listed());
    t.show("p1");
    await settle();
    openEverything(t);

    t.show("p2");

    expect(leftovers(t)).toEqual(NOTHING_LEFT);
  });

  it("消えたプロジェクトの確認は_一覧から削除したあとの別のプロジェクトに出ない", async () => {
    const t = setup();
    t.fs.set("p1:", listed(file("a.ts")));
    t.fs.set("p2:", listed());
    t.show("p1");
    await settle();
    t.ui.getState().openTreeConflict({ request: { op: "paste", projectId: "p1", destDir: "" }, name: "a.ts", total: 1 });
    t.show("p1", [project("p1", { missing: true }), project("p2")]);

    // 一覧から削除すると、p2 が選ばれる。
    t.show("p2", [project("p2")]);

    expect(t.ui.getState().treeConflict).toBeNull();
    expect(t.ui.getState().moveConfirmation).toBeNull();
  });

  it("表示中のプロジェクトが変わらない写しの更新では消さない", async () => {
    const t = setup();
    t.fs.set("p1:", listed(file("a.ts")));
    t.show("p1");
    await settle();
    openEverything(t);

    t.show("p1", [project("p1", { showHidden: true }), project("p2")]);

    expect(leftovers(t)).toEqual({
      treeMenu: expect.objectContaining({ projectId: "p1" }),
      inlineEdit: expect.objectContaining({ projectId: "p1" }),
      treeConflict: expect.objectContaining({ name: "a.ts" }),
      moveConfirmation: expect.objectContaining({ projectId: "p1" }),
      treeDragging: true,
      treeFocused: true,
    });
  });

  it("破棄したあとに届いた応答と変更では状態を変えない", async () => {
    const t = setup();
    t.holdKeys.add("p1:");
    t.show("p1");
    await settle();
    const before = t.tree.getState();

    t.controller.dispose();
    t.held.get("p1:")?.[0]?.resolve(listed(file("a.ts")));
    t.controller.handleTreeChange({ projectId: "p1", dirs: [""], paths: [], fullReload: true });
    t.show("p2");
    t.ui.getState().openTreeMenu("p1", { kind: "blank" }, { x: 0, y: 0 });
    t.controller.expand("src");
    await settle();

    expect(t.tree.getState()).toBe(before);
    expect(t.listCalls()).toHaveLength(1);
  });
});

describe("展開状態の保存と復元(T59a。FR-020)", () => {
  it("起動後に初めて出すツリーで保存値を読み_親から順に開き直す", async () => {
    const t = setup({ p1: ["src", "src/a"] });
    t.fs.set("p1:", listed(dir("src"), file("README.md")));
    t.fs.set("p1:src", listed(dir("a"), file("b.ts")));
    t.fs.set("p1:src/a", listed(file("c.ts")));

    t.show("p1");
    await settle();
    await settle();

    expect(t.rowPaths()).toEqual(["src", "src/a", "src/a/c.ts", "src/b.ts", "README.md"]);
    expect(t.listCalls().map((c) => c.path)).toEqual(["", "src", "src/a"]);
    expect(t.fake.calls.filter((c) => c.command === "get_tree_expanded")).toEqual([
      { command: "get_tree_expanded", args: { projectId: "p1" } },
    ]);
    // 保存値と同じなので送らない
    t.flushSaves();
    expect(t.saveCalls()).toEqual([]);
    expect(t.errors).toEqual([]);
  });

  it("無くなったフォルダは黙って外し_外した形を送る", async () => {
    const t = setup({ p1: ["src", "src/a", "src/a/deep", "gone"] });
    t.fs.set("p1:", listed(dir("src")));
    t.fs.set("p1:src", listed(file("b.ts")));

    t.show("p1");
    await settle();
    await settle();

    expect(t.rowPaths()).toEqual(["src", "src/b.ts"]);
    expect(t.errors).toEqual([]);
    t.flushSaves();
    expect(t.saveCalls()).toEqual([{ projectId: "p1", paths: ["src"] }]);
  });

  it("開閉は少し待ってまとめて送り_見えている展開だけを浅い順に送る", async () => {
    const t = setup();
    t.fs.set("p1:", listed(dir("src"), dir("docs")));
    t.fs.set("p1:src", listed(dir("a")));
    t.fs.set("p1:src/a", listed());
    t.fs.set("p1:docs", listed());
    t.show("p1");
    await settle();

    t.controller.expand("src");
    await settle();
    t.controller.expand("src/a");
    t.controller.expand("docs");
    await settle();
    expect(t.saveCalls()).toEqual([]);
    t.flushSaves();
    expect(t.saveCalls()).toEqual([{ projectId: "p1", paths: ["docs", "src", "src/a"] }]);

    // src を閉じると、その下の展開は送らない
    t.controller.collapse("src");
    t.flushSaves();
    expect(t.saveCalls().at(-1)).toEqual({ projectId: "p1", paths: ["docs"] });

    // 変わらなければ送らない
    t.controller.select("docs");
    t.flushSaves();
    expect(t.saveCalls()).toHaveLength(2);
  });

  it("保存値を読むまでと開き直しのあいだは送らない", async () => {
    const pending = deferred<string[]>();
    const t = setup({ p1: pending });
    t.fs.set("p1:", listed(dir("src"), dir("docs")));
    t.fs.set("p1:src", listed());
    t.fs.set("p1:docs", listed());
    t.show("p1");
    await settle();

    t.controller.expand("docs");
    await settle();
    t.flushSaves();
    expect(t.saveCalls()).toEqual([]);

    pending.resolve(["src"]);
    await settle();
    await settle();
    t.flushSaves();
    expect(t.saveCalls()).toEqual([{ projectId: "p1", paths: ["docs", "src"] }]);
  });

  it("開き直しの途中でフォルダを読めなかったら保存値を送らない", async () => {
    const t = setup({ p1: ["src", "src/a", "docs"] });
    t.fs.set("p1:", listed(dir("src"), dir("docs"), dir("other")));
    t.fs.set("p1:docs", listed());
    t.fs.set("p1:other", listed());
    t.holdKeys.add("p1:src");

    t.show("p1");
    await settle();
    await settle();
    t.held.get("p1:src")?.[0]?.reject("一時的に読めない");
    await settle();
    await settle();

    // 読めなかった src と、その下の src/a を外した形で保存値を上書きしない
    t.flushSaves();
    expect(t.saveCalls()).toEqual([]);
    // その後の開閉でも、減った形を送らない
    t.controller.expand("other");
    await settle();
    t.flushSaves();
    expect(t.saveCalls()).toEqual([]);
  });

  it("ルートを読めないまま保存値が届いても送らない", async () => {
    const t = setup({ p1: ["src"] });
    t.holdKeys.add("p1:");

    t.show("p1");
    await settle();
    t.held.get("p1:")?.[0]?.reject("一時的に読めない");
    await settle();
    await settle();

    t.flushSaves();
    expect(t.saveCalls()).toEqual([]);
  });

  it("保存値を読めなかったら_そのあとの開閉でも送らない", async () => {
    const pending = deferred<string[]>();
    const t = setup({ p1: pending });
    t.fs.set("p1:", listed(dir("src")));
    t.fs.set("p1:src", listed());
    t.show("p1");
    await settle();

    pending.reject("読めない");
    await settle();
    t.controller.expand("src");
    await settle();
    t.flushSaves();
    expect(t.saveCalls()).toEqual([]);
  });

  it("切り替えて戻っても保存値は読み直さない", async () => {
    const t = setup({ p1: ["src"] });
    t.fs.set("p1:", listed(dir("src")));
    t.fs.set("p1:src", listed());
    t.fs.set("p2:", listed());
    t.show("p1");
    await settle();
    t.show("p2");
    await settle();
    t.show("p1");
    await settle();

    expect(t.fake.calls.filter((c) => c.command === "get_tree_expanded").map((c) => c.args)).toEqual([
      { projectId: "p1" },
      { projectId: "p2" },
    ]);
    expect(t.rowPaths()).toEqual(["src"]);
  });
});

describe("最近変わった項目の目印(T59b)", () => {
  async function srcOpen() {
    const t = setup();
    t.fs.set("p1:", listed(dir("src"), file("README.md")));
    t.fs.set("p1:src", listed(dir("lib"), file("b.ts")));
    t.show("p1");
    await settle();
    t.controller.expand("src");
    await settle();
    return t;
  }

  it("変わった項目に目印が付き_30_秒で消え_そのあとタイマーは止まる", async () => {
    const t = await srcOpen();
    expect(t.timers).toHaveLength(0);

    t.controller.handleTreeChange({ projectId: "p1", dirs: ["src"], paths: ["src/b.ts"], fullReload: false });
    expect(t.marked()).toEqual(["src/b.ts"]);
    expect(t.timers).toHaveLength(1);

    t.advance(29_999);
    expect(t.marked()).toEqual(["src/b.ts"]);
    t.advance(1);
    expect(t.marked()).toEqual([]);
    expect(t.timers).toHaveLength(0);
  });

  it("閉じたフォルダの中の変更はそのフォルダに付き_開くと項目に移る", async () => {
    const t = await srcOpen();
    t.controller.collapse("src");
    t.controller.handleTreeChange({ projectId: "p1", dirs: ["src"], paths: ["src/b.ts"], fullReload: false });
    expect(t.marked()).toEqual(["src"]);

    t.controller.expand("src");
    expect(t.marked()).toEqual(["src/b.ts"]);
  });

  it("全部読み直しの印では付けない", async () => {
    const t = await srcOpen();
    t.controller.handleTreeChange({ projectId: "p1", dirs: [], paths: [], fullReload: true });
    expect(t.marked()).toEqual([]);
    expect(t.timers).toHaveLength(0);
  });

  it("保留中も目印は付く", async () => {
    const t = await srcOpen();
    t.ui.getState().openTreeMenu("p1", { kind: "blank" }, { x: 0, y: 0 });
    t.controller.handleTreeChange({ projectId: "p1", dirs: [""], paths: ["README.md"], fullReload: false });
    expect(t.marked()).toEqual(["README.md"]);
  });

  it("あとから届いた目印は数え直し_タイマーは次に消える時刻に合わせ直す", async () => {
    const t = await srcOpen();
    t.controller.handleTreeChange({ projectId: "p1", dirs: ["src"], paths: ["src/b.ts"], fullReload: false });
    t.advance(10_000);
    t.controller.handleTreeChange({ projectId: "p1", dirs: [""], paths: ["README.md"], fullReload: false });
    expect(t.timers).toHaveLength(1);

    t.advance(20_000);
    expect(t.marked()).toEqual(["README.md"]);
    expect(t.timers).toHaveLength(1);
    t.advance(10_000);
    expect(t.marked()).toEqual([]);
    expect(t.timers).toHaveLength(0);
  });

  it("破棄するとタイマーを止める", async () => {
    const t = await srcOpen();
    t.controller.handleTreeChange({ projectId: "p1", dirs: ["src"], paths: ["src/b.ts"], fullReload: false });
    t.controller.dispose();
    expect(t.timers).toHaveLength(0);
  });
});

describe("treeStore の生成", () => {
  it("生成関数ごとに別のストアになる", () => {
    const a = createTreeStore();
    const b = createTreeStore();

    a.setState({ activeProjectId: "p1" });

    expect(b.getState().activeProjectId).toBeNull();
  });
});

describe("treeStore(ファイル名の絞り込み。T59c)", () => {
  async function opened() {
    const t = setup();
    t.fs.set("p1:", listed(dir("src"), file("README.md")));
    t.fs.set("p1:src", listed(file("a.ts"), file("b.css"), file("c.ts")));
    t.fs.set("p2:", listed(file("x.ts")));
    t.show("p1");
    await settle();
    t.controller.expand("src");
    await settle();
    return t;
  }

  it("絞り込みの文字列で行が当たる項目と祖先だけになり_空に戻すと元の行", async () => {
    const t = await opened();

    t.controller.setFilter("TS");
    expect(t.rowPaths()).toEqual(["src", "src/a.ts", "src/c.ts"]);
    expect(t.tree.getState().filters.get("p1")).toBe("TS");

    t.controller.setFilter("");
    expect(t.rowPaths()).toEqual(["src", "src/a.ts", "src/b.css", "src/c.ts", "README.md"]);
  });

  it("絞り込みはプロジェクトごとに持ち_ほかのプロジェクトに切り替えると効かない", async () => {
    const t = await opened();
    t.controller.setFilter("css");

    t.show("p2");
    await settle();
    expect(t.rowPaths()).toEqual(["x.ts"]);

    t.show("p1");
    await settle();
    expect(t.rowPaths()).toEqual(["src", "src/b.css"]);
  });

  it("絞り込みで隠れた行は選択から外す", async () => {
    const t = await opened();
    t.controller.select("src/a.ts");
    t.controller.toggleSelect("src/b.css");

    t.controller.setFilter("css");

    const model = activeTreeModel(t.tree.getState());
    expect([...(model?.selection ?? [])]).toEqual(["src/b.css"]);
    expect(model?.selected).toBe("src/b.css");
  });

  it("範囲の選択は絞り込んだあとの見えている行で数える", async () => {
    const t = await opened();
    t.controller.setFilter("ts");
    t.controller.select("src");

    t.controller.selectRange("src/c.ts");

    expect([...(activeTreeModel(t.tree.getState())?.selection ?? [])]).toEqual(["src", "src/a.ts", "src/c.ts"]);
  });

  it("絞り込み中に作った項目が見えなければ_読み直しのあとで選択から外す", async () => {
    const t = await opened();
    t.controller.setFilter("ts");

    // 作った・複製した項目(reveal)。親の読み直しが届いてから見えるかを決める。
    t.fs.set("p1:src", listed(file("a.ts"), file("b.css"), file("c.ts"), file("d.css"), file("e.ts")));
    t.controller.refresh("p1", ["src"]);
    t.controller.reveal("p1", "src/d.css");
    await settle();
    let model = activeTreeModel(t.tree.getState());
    expect([...(model?.selection ?? [])]).toEqual([]);
    expect(model?.selected).toBeNull();

    // 見える項目は選んだまま。
    t.controller.refresh("p1", ["src"]);
    t.controller.reveal("p1", "src/e.ts");
    await settle();
    model = activeTreeModel(t.tree.getState());
    expect([...(model?.selection ?? [])]).toEqual(["src/e.ts"]);
  });

  it("絞り込み中に外の変更で見えなくなった行は選択から外す", async () => {
    const t = await opened();
    t.controller.setFilter("ts");
    t.controller.select("src");

    // src の中の当たる項目が無くなると、src も見えなくなる(フォルダ自体は残る)。
    t.fs.set("p1:src", listed(file("b.css")));
    t.controller.handleTreeChange({ projectId: "p1", dirs: ["src"], paths: ["src/a.ts", "src/c.ts"], fullReload: false });
    await settle();

    expect(t.rowPaths()).not.toContain("src");
    const model = activeTreeModel(t.tree.getState());
    expect([...(model?.selection ?? [])]).toEqual([]);
    expect(model?.selected).toBeNull();
  });

  it("写しから消えたプロジェクトの絞り込みは忘れる", async () => {
    const t = await opened();
    t.controller.setFilter("ts");

    t.show("p2", [project("p2")]);
    await settle();

    expect(t.tree.getState().filters.has("p1")).toBe(false);
  });
});
