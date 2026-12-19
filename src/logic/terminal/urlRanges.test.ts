import { describe, expect, it } from "vitest";

import { type CellText, findUrlRanges } from "./urlRanges";

/** 1 文字 1 桁の行(全角の文字は 2 桁で、2 桁目は幅 0 の空のセル。xterm.js と同じ)。 */
function row(text: string, cols = text.length): CellText[] {
  const cells: CellText[] = [];
  for (const ch of text) {
    const wide = /[^\u0000-ÿ]/u.test(ch);
    cells.push({ chars: ch, width: wide ? 2 : 1 });
    if (wide) cells.push({ chars: "", width: 0 });
  }
  while (cells.length < cols) cells.push({ chars: "", width: 1 });
  return cells;
}

describe("findUrlRanges", () => {
  it("1 行の中の URL の桁を 1 から数えた両端を含む範囲で返す", () => {
    expect(findUrlRanges([row("go https://a.example/x now", 40)])).toEqual([
      { url: "https://a.example/x", start: { x: 4, y: 0 }, end: { x: 22, y: 0 } },
    ]);
  });

  it("全角の文字の隣では_全角の幅 2 桁を数えて位置を合わせる", () => {
    // 「詳細は」は 6 桁ぶん。URL は 7 桁目から
    const ranges = findUrlRanges([row("詳細はhttps://a.example/を見て", 40)]);
    expect(ranges).toEqual([{ url: "https://a.example/", start: { x: 7, y: 0 }, end: { x: 24, y: 0 } }]);
  });

  it("折り返した行をまたぐ URL は_行をまたいだ範囲で返す", () => {
    const ranges = findUrlRanges([row("see https://a.ex"), row("ample/long tail")]);
    expect(ranges).toEqual([{ url: "https://a.example/long", start: { x: 5, y: 0 }, end: { x: 10, y: 1 } }]);
  });

  it("空のセルは空白として扱い_URL をそこで切る", () => {
    const cells = row("https://a.example", 30);
    cells.push(...row("next"));
    expect(findUrlRanges([cells]).map((r) => r.url)).toEqual(["https://a.example"]);
  });

  it("URL が無ければ空", () => {
    expect(findUrlRanges([row("plain text")])).toEqual([]);
    expect(findUrlRanges([])).toEqual([]);
  });
});
