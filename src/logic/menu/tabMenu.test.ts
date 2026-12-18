import { describe, expect, it } from "vitest";

import { buildTabMenu, type TabRef, tabsToClose } from "./tabMenu";

const T1: TabRef = { kind: "terminal", id: "t1" };
const T2: TabRef = { kind: "terminal", id: "t2" };
const E1: TabRef = { kind: "editor", id: "e1" };
const E2: TabRef = { kind: "editor", id: "e2" };
const ORDER = [T1, T2, E1, E2];

/** 閉じる 3 つの項目(「新規ターミナル」と区切りのあと)。 */
const enabled = (order: readonly TabRef[], target: TabRef) =>
  all(order, target)
    .slice(2, 5)
    .map((row) => (row === "-" ? row : [row[0], row[1]]));
const all = (order: readonly TabRef[], target: TabRef | null, canAdd = true) =>
  buildTabMenu(order, target, canAdd).map((entry) =>
    entry.kind === "command" ? ([entry.label, entry.enabled, entry.command] as const) : "-",
  );

describe("buildTabMenu", () => {
  it("先頭に新規ターミナル_区切りのあとに閉じる 3 つの項目", () => {
    expect(all(ORDER, E1)).toEqual([
      ["新規ターミナル", true, "new-terminal"],
      "-",
      ["タブを閉じる", true, "close"],
      ["ほかのタブを閉じる", true, "close-others"],
      ["これより右を閉じる", true, "close-right"],
    ]);
    expect(all(ORDER, T2).slice(0, 5)).toEqual([
      ["新規ターミナル", true, "new-terminal"],
      "-",
      ["タブを閉じる", true, "close"],
      ["ほかのタブを閉じる", true, "close-others"],
      ["これより右を閉じる", true, "close-right"],
    ]);
    // エディタのタブの上でも同じ(開くのはターミナル)
    expect(all(ORDER, E1)[0]).toEqual(["新規ターミナル", true, "new-terminal"]);
  });

  it("ターミナルのタブでは最後に区切りと「名前を変更…」を出す(T57d)_エディタのタブには出さない", () => {
    expect(all(ORDER, T1).slice(5)).toEqual(["-", ["名前を変更…", true, "rename"]]);
    expect(all(ORDER, E1)).toHaveLength(5);
    expect(all(ORDER, E1)).not.toContainEqual(["名前を変更…", true, "rename"]);
  });

  it("タブバーの余白(対象のタブなし)では新規ターミナルだけ", () => {
    expect(all(ORDER, null)).toEqual([["新規ターミナル", true, "new-terminal"]]);
    expect(all([], null)).toEqual([["新規ターミナル", true, "new-terminal"]]);
  });

  it("新しいタブを開けないプロジェクトでは新規ターミナルを選べない(出したまま薄くする)", () => {
    expect(all(ORDER, T2, false)[0]).toEqual(["新規ターミナル", false, "new-terminal"]);
    expect(all(ORDER, null, false)).toEqual([["新規ターミナル", false, "new-terminal"]]);
    // 閉じる項目は変わらない
    expect(all(ORDER, T2, false).slice(2)).toEqual(all(ORDER, T2, true).slice(2));
  });

  it("閉じる 3 つの項目を決まった順に出す", () => {
    expect(enabled(ORDER, T2)).toEqual([
      ["タブを閉じる", true],
      ["ほかのタブを閉じる", true],
      ["これより右を閉じる", true],
    ]);
  });

  it("右端のタブでは「これより右を閉じる」、1 枚だけなら「ほかのタブを閉じる」も選べない", () => {
    expect(enabled(ORDER, E2)[2]).toEqual(["これより右を閉じる", false]);
    expect(enabled([T1], T1)).toEqual([
      ["タブを閉じる", true],
      ["ほかのタブを閉じる", false],
      ["これより右を閉じる", false],
    ]);
  });

  it("ID が同じでも種類が違うタブは別のタブ", () => {
    const sameId: TabRef = { kind: "editor", id: "t1" };
    expect(enabled([T1, sameId], sameId)[2]).toEqual(["これより右を閉じる", false]);
    expect(enabled([T1], sameId).every((row) => row !== "-" && row[1] === false)).toBe(true);
  });
});

describe("tabsToClose", () => {
  it("タブを閉じる: そのタブだけ", () => {
    expect(tabsToClose(ORDER, E1, "close")).toEqual({ terminalIds: [], editorIds: ["e1"] });
  });

  it("ほかのタブを閉じる: そのタブ以外を種類ごとに", () => {
    expect(tabsToClose(ORDER, T2, "close-others")).toEqual({ terminalIds: ["t1"], editorIds: ["e1", "e2"] });
  });

  it("これより右を閉じる: 見えている並びで右にあるもの(ターミナルの右はエディタも含む)", () => {
    expect(tabsToClose(ORDER, T1, "close-right")).toEqual({ terminalIds: ["t2"], editorIds: ["e1", "e2"] });
    expect(tabsToClose(ORDER, E1, "close-right")).toEqual({ terminalIds: [], editorIds: ["e2"] });
    expect(tabsToClose(ORDER, E2, "close-right")).toEqual({ terminalIds: [], editorIds: [] });
  });

  it("並びに無いタブなら何も閉じない", () => {
    expect(tabsToClose(ORDER, { kind: "terminal", id: "gone" }, "close-others")).toEqual({
      terminalIds: [],
      editorIds: [],
    });
  });
});
