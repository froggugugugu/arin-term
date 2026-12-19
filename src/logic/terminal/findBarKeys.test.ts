import { describe, expect, it } from "vitest";

import { findBarKeyAction, findCountLabel } from "./findBarKeys";

const key = (k: string, mods: { shiftKey?: boolean; isComposing?: boolean; keyCode?: number } = {}) => ({
  key: k,
  shiftKey: mods.shiftKey ?? false,
  isComposing: mods.isComposing ?? false,
  keyCode: mods.keyCode ?? 0,
});

describe("findBarKeyAction(検索の帯の入力欄のキー。T61a)", () => {
  it("Enter で次へ_⇧Enter で前へ_Esc で閉じる", () => {
    expect(findBarKeyAction(key("Enter"))).toBe("next");
    expect(findBarKeyAction(key("Enter", { shiftKey: true }))).toBe("previous");
    expect(findBarKeyAction(key("Escape"))).toBe("close");
  });

  it("日本語入力の変換中の Enter・Esc では動かさない", () => {
    expect(findBarKeyAction(key("Enter", { isComposing: true }))).toBeNull();
    expect(findBarKeyAction(key("Escape", { isComposing: true }))).toBeNull();
    // WebKit は変換を確定する Enter を keyCode 229 で送ることがある
    expect(findBarKeyAction(key("Enter", { keyCode: 229 }))).toBeNull();
  });

  it("ほかのキーは入力欄の既定のまま", () => {
    expect(findBarKeyAction(key("a"))).toBeNull();
    expect(findBarKeyAction(key("ArrowDown"))).toBeNull();
  });
});

describe("findCountLabel(検索の帯の件数の表示。T61a)", () => {
  it("今の位置と数を出し_無ければ見つかりません_空なら出さない", () => {
    expect(findCountLabel("", null)).toBe("");
    expect(findCountLabel("err", null)).toBe("");
    expect(findCountLabel("err", { index: 0, count: 3 })).toBe("1 / 3");
    expect(findCountLabel("err", { index: 2, count: 3 })).toBe("3 / 3");
    expect(findCountLabel("err", { index: -1, count: 0 })).toBe("見つかりません");
  });

  it("数が多すぎて位置を出せないときは数だけ出す", () => {
    expect(findCountLabel("e", { index: -1, count: 1000 })).toBe("1000 件以上");
  });
});
