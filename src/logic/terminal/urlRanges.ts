// ターミナルのセルの並びから URL の範囲を出す(T61b。ADR-025)。純粋な関数。
// xterm.js のリンクの提供(src/terminal/xterm/)が、折り返しでつながった行のセルを渡して使う。
//
// セルは xterm.js と同じ形: 全角の文字は幅 2 のセルと、それに続く幅 0 のセル(中身は空)。空のセルは空白とみなす。
// 返す範囲は xterm.js の IBufferRange と同じく、桁は 1 から数えて両端を含む。行は渡した行の並びの位置(0 から)。

import { findUrls } from "./urlFind";

/** セル 1 つの文字と幅。 */
export interface CellText {
  readonly chars: string;
  readonly width: number;
}

export interface UrlRange {
  readonly url: string;
  readonly start: { readonly x: number; readonly y: number };
  readonly end: { readonly x: number; readonly y: number };
}

interface Position {
  readonly x: number;
  readonly y: number;
  readonly width: number;
}

/** 行の並び(折り返しでつながった 1 つの論理行)の中の URL の範囲。 */
export function findUrlRanges(rows: readonly (readonly CellText[])[]): UrlRange[] {
  let text = "";
  // 文字列の位置(UTF-16 の単位)ごとの、セルの桁(0 から)・行・幅
  const positions: Position[] = [];
  rows.forEach((cells, y) => {
    cells.forEach((cell, x) => {
      if (cell.width === 0) return;
      const chars = cell.chars === "" ? " " : cell.chars;
      text += chars;
      for (let i = 0; i < chars.length; i += 1) positions.push({ x, y, width: cell.width });
    });
  });
  return findUrls(text).flatMap((match) => {
    const first = positions[match.start];
    const last = positions[match.end - 1];
    if (first === undefined || last === undefined) return [];
    return [
      {
        url: match.url,
        start: { x: first.x + 1, y: first.y },
        end: { x: last.x + last.width, y: last.y },
      },
    ];
  });
}
