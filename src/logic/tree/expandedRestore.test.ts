import { describe, expect, it } from "vitest";

import { restoreExpanded, visibleExpanded } from "./expandedRestore";
import { applyDirListing, collapseDir, createTreeModel, expandDir, type TreeModel } from "./treeModel";
import type { TreeEntry } from "./types";

const folder = (name: string): TreeEntry => ({ name, kind: "directory" });
const file = (name: string): TreeEntry => ({ name, kind: "file" });

function withRoot(entries: readonly TreeEntry[]): TreeModel {
  return applyDirListing(createTreeModel(), "", entries);
}

function open(model: TreeModel, dir: string, entries: readonly TreeEntry[]): TreeModel {
  return applyDirListing(expandDir(model, dir).model, dir, entries);
}

describe("保存する展開状態(T59a)", () => {
  it("見えている展開だけを浅い順に返す", () => {
    let model = withRoot([folder("src"), folder("docs")]);
    model = open(model, "src", [folder("a"), folder("b")]);
    model = open(model, "src/b", [folder("x")]);
    model = open(model, "docs", []);
    expect(visibleExpanded(model)).toEqual(["docs", "src", "src/b"]);

    // 閉じたフォルダの下の展開は覚えているが保存しない
    model = collapseDir(model, "src");
    expect(visibleExpanded(model)).toEqual(["docs"]);
  });

  it("何も開いていなければ空", () => {
    expect(visibleExpanded(withRoot([folder("src")]))).toEqual([]);
  });
});

describe("展開状態の復元(T59a)", () => {
  it("ルートの中身が届く前は待ち_届いたら直下を開いて中身を求める", () => {
    const pending = new Set(["src", "src/a"]);
    const waiting = restoreExpanded(createTreeModel(), pending);
    expect(waiting.load).toEqual([]);
    expect([...waiting.pending]).toEqual(["src", "src/a"]);

    const step = restoreExpanded(withRoot([folder("src"), file("README.md")]), pending);
    expect(step.load).toEqual(["src"]);
    expect(step.model.expanded.has("src")).toBe(true);
    expect([...step.pending]).toEqual(["src/a"]);

    // src の中身が届いたら src/a を開く
    const next = restoreExpanded(applyDirListing(step.model, "src", [folder("a")]), step.pending);
    expect(next.load).toEqual(["src/a"]);
    expect(next.pending.size).toBe(0);
    expect(visibleExpanded(next.model)).toEqual(["src", "src/a"]);
  });

  it("無くなったフォルダとファイルになったものは黙って外し_子孫も外す", () => {
    const step = restoreExpanded(withRoot([folder("src"), file("docs")]), new Set(["gone", "gone/x", "docs", "src"]));
    expect(step.load).toEqual(["src"]);
    expect(step.pending.size).toBe(0);
    expect(visibleExpanded(step.model)).toEqual(["src"]);

    // 外で src/a を消してから起動した
    const next = restoreExpanded(applyDirListing(step.model, "src", [file("b.ts")]), new Set(["src/a", "src/a/deep"]));
    expect(next.load).toEqual([]);
    expect(next.pending.size).toBe(0);
    expect(visibleExpanded(next.model)).toEqual(["src"]);
  });

  it("読み込み済みのフォルダは読み直さずに開く", () => {
    const loaded = applyDirListing(open(withRoot([folder("src")]), "src", []), "src", []);
    const closed = collapseDir(loaded, "src");
    const step = restoreExpanded(closed, new Set(["src"]));
    expect(step.load).toEqual([]);
    expect(step.model.expanded.has("src")).toBe(true);
  });

  it("親を開けなかった(読み込み中でも開き待ちでもない)ものは外す", () => {
    const model = withRoot([folder("src")]);
    const step = restoreExpanded(model, new Set(["lib/a"]));
    expect(step.pending.size).toBe(0);
    expect(step.load).toEqual([]);
  });
});
