import { describe, expect, it } from "vitest";

import {
  addRecentChanges,
  createRecentChanges,
  MAX_RECENT_CHANGES,
  markedRows,
  nextExpiry,
  pruneRecentChanges,
  RECENT_CHANGE_MS,
} from "./recentChanges";
import { applyDirListing, collapseDir, createTreeModel, expandDir, type TreeModel } from "./treeModel";
import type { TreeEntry } from "./types";

const folder = (name: string): TreeEntry => ({ name, kind: "directory" });
const file = (name: string): TreeEntry => ({ name, kind: "file" });

function open(model: TreeModel, dir: string, entries: readonly TreeEntry[]): TreeModel {
  return applyDirListing(expandDir(model, dir).model, dir, entries);
}

/** ルートに src(中に b.ts と lib)と README.md があり、src を開いた木。 */
function srcOpen(): TreeModel {
  const model = applyDirListing(createTreeModel(), "", [folder("src"), file("README.md")]);
  return open(model, "src", [folder("lib"), file("b.ts")]);
}

describe("最近変わった項目の表(T59b)", () => {
  it("届いた項目に目印が付き_30_秒たつと消える", () => {
    expect(RECENT_CHANGE_MS).toBe(30_000);
    const marks = addRecentChanges(createRecentChanges(), ["src/b.ts"], 1_000);
    expect(markedRows(marks, srcOpen())).toEqual(new Set(["src/b.ts"]));

    expect(pruneRecentChanges(marks, 30_999).size).toBe(1);
    const later = pruneRecentChanges(marks, 31_000);
    expect(later.size).toBe(0);
    expect(markedRows(later, srcOpen()).size).toBe(0);
  });

  it("同じ項目がまた変わると_30_秒を数え直す", () => {
    let marks = addRecentChanges(createRecentChanges(), ["a"], 0);
    marks = addRecentChanges(marks, ["a"], 20_000);
    expect(pruneRecentChanges(marks, 40_000).has("a")).toBe(true);
    expect(pruneRecentChanges(marks, 50_000).has("a")).toBe(false);
  });

  it("消えるものが無ければ同じ値を返す", () => {
    const marks = addRecentChanges(createRecentChanges(), ["a"], 0);
    expect(pruneRecentChanges(marks, 10)).toBe(marks);
    expect(addRecentChanges(marks, [], 10)).toBe(marks);
  });

  it("次に消える時刻は一番早いもの_無ければ_null", () => {
    expect(nextExpiry(createRecentChanges())).toBeNull();
    let marks = addRecentChanges(createRecentChanges(), ["a"], 5_000);
    marks = addRecentChanges(marks, ["b"], 1_000);
    expect(nextExpiry(marks)).toBe(31_000);
  });

  it("折りたたんだフォルダの中の変更はそのフォルダに付ける", () => {
    const marks = addRecentChanges(createRecentChanges(), ["src/b.ts", "src/lib/deep/x.ts"], 0);
    // src は開いている。lib は閉じているので lib に付ける
    expect(markedRows(marks, srcOpen())).toEqual(new Set(["src/b.ts", "src/lib"]));
    // src を閉じれば src に付ける
    expect(markedRows(marks, collapseDir(srcOpen(), "src"))).toEqual(new Set(["src"]));
  });

  it("開いても中身を待っているフォルダの中の変更はそのフォルダに付ける", () => {
    const model = expandDir(applyDirListing(createTreeModel(), "", [folder("src")]), "src").model;
    const marks = addRecentChanges(createRecentChanges(), ["src/b.ts"], 0);
    expect(markedRows(marks, model)).toEqual(new Set(["src"]));
  });

  it("表は上限を超えたら古いものから捨てる", () => {
    const many = Array.from({ length: MAX_RECENT_CHANGES + 5 }, (_, i) => `f${i}`);
    const marks = addRecentChanges(createRecentChanges(), many, 0);
    expect(marks.size).toBe(MAX_RECENT_CHANGES);
    expect(marks.has("f0")).toBe(false);
    expect(marks.has(`f${MAX_RECENT_CHANGES + 4}`)).toBe(true);
  });
});
