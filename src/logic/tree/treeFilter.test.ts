import { describe, expect, it } from "vitest";

import { filterTreeRows, nameMatchesFilter, normalizeTreeFilter } from "./treeFilter";
import { applyDirListing, createTreeModel, expandDir, flattenRows, type TreeModel, type TreeRow } from "./treeModel";
import type { TreeEntry } from "./types";

const folder = (name: string): TreeEntry => ({ name, kind: "directory" });
const file = (name: string): TreeEntry => ({ name, kind: "file" });

const outline = (rows: readonly TreeRow[]): string[] => rows.map((row) => `${"  ".repeat(row.depth)}${row.name}`);

function open(model: TreeModel, dir: string, entries: readonly TreeEntry[]): TreeModel {
  return applyDirListing(expandDir(model, dir).model, dir, entries);
}

/** src(開いている。中に lib(開いている)と main.ts)・docs(閉じている。中身は読み込み済み)・vendor(未読込)・README.md。 */
function sample(): TreeModel {
  let model = applyDirListing(createTreeModel(), "", [folder("src"), folder("docs"), folder("vendor"), file("README.md")]);
  model = open(model, "src", [folder("lib"), file("main.ts"), file("style.css")]);
  model = open(model, "src/lib", [file("util.ts"), file("deep.rs")]);
  model = open(model, "docs", [file("guide.ts")]);
  // docs を閉じる(中身は読み込み済みのまま)
  model = { ...model, expanded: new Set([...model.expanded].filter((dir) => dir !== "docs")) };
  return model;
}

describe("絞り込みの文字列(T59c)", () => {
  it("前後の空白を除き_NFC にそろえて小文字にする", () => {
    expect(normalizeTreeFilter("  ReadMe ")).toBe("readme");
    expect(normalizeTreeFilter("が")).toBe("が");
  });

  it("空白だけなら空(絞り込まない)", () => {
    expect(normalizeTreeFilter("   ")).toBe("");
    expect(normalizeTreeFilter("")).toBe("");
  });

  it("名前の一致は大文字・小文字を区別しない", () => {
    expect(nameMatchesFilter("README.md", "readme")).toBe(true);
    expect(nameMatchesFilter("readme.md", normalizeTreeFilter("README"))).toBe(true);
    expect(nameMatchesFilter("main.ts", "css")).toBe(false);
  });

  it("名前が NFD(濁点が別の文字)でも NFC の入力に当たる_逆も同じ", () => {
    const nfd = "がいど.md"; // がいど(NFD)
    const nfc = "がいど.md"; // がいど(NFC)
    expect(nameMatchesFilter(nfd, normalizeTreeFilter("がい"))).toBe(true);
    expect(nameMatchesFilter(nfc, normalizeTreeFilter("がい"))).toBe(true);
  });

  it("日本語の名前の一部に当たる", () => {
    expect(nameMatchesFilter("設計メモ.md", normalizeTreeFilter("メモ"))).toBe(true);
    expect(nameMatchesFilter("設計メモ.md", normalizeTreeFilter("議事"))).toBe(false);
  });
});

describe("行の絞り込み(T59c。FR-021)", () => {
  it("入力が空なら元の行の並びをそのまま返す", () => {
    const rows = flattenRows(sample());
    expect(filterTreeRows(rows, "")).toBe(rows);
    expect(filterTreeRows(rows, "  ")).toBe(rows);
  });

  it("名前に当たる項目と_その祖先のフォルダだけを元の順で残す", () => {
    const rows = flattenRows(sample());
    expect(outline(filterTreeRows(rows, "ts"))).toEqual(["src", "  lib", "    util.ts", "  main.ts"]);
  });

  it("フォルダ自身が当たれば残り_当たらない子は残さない", () => {
    const rows = flattenRows(sample());
    expect(outline(filterTreeRows(rows, "LIB"))).toEqual(["src", "  lib"]);
  });

  it("閉じたフォルダ(読み込み済みでも)と未読込のフォルダの中は対象にしない", () => {
    const rows = flattenRows(sample());
    // docs/guide.ts は閉じたフォルダの中、vendor は未読込
    expect(outline(filterTreeRows(rows, "guide"))).toEqual([]);
    expect(outline(filterTreeRows(rows, "o"))).toEqual(["docs", "vendor"]);
  });

  it("当たる項目が無ければ空の並び", () => {
    expect(filterTreeRows(flattenRows(sample()), "zzz")).toEqual([]);
  });

  it("残った行の深さ・開閉の印は元の行のまま", () => {
    const rows = flattenRows(sample());
    const filtered = filterTreeRows(rows, "deep");
    expect(filtered.map((row) => [row.path, row.depth, row.expanded])).toEqual([
      ["src", 0, true],
      ["src/lib", 1, true],
      ["src/lib/deep.rs", 2, false],
    ]);
    for (const row of filtered) expect(rows).toContain(row);
  });

  it("10 万行でも 1 回の絞り込みが短い時間で終わる", () => {
    const entries = Array.from({ length: 100_000 }, (_, i) => file(`file-${i}.txt`));
    let model = applyDirListing(createTreeModel(), "", [folder("big")]);
    model = open(model, "big", entries);
    const rows = flattenRows(model);
    const started = Date.now();
    const filtered = filterTreeRows(rows, "file-9999");
    const elapsed = Date.now() - started;
    expect(filtered.length).toBe(1 + 11); // big と file-9999・file-99990〜99999
    expect(elapsed).toBeLessThan(500);
  });
});
