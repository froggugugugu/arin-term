// ターミナルの検索(T61a)の一致の色。純粋な関数。
// 色はターミナルの配色(terminalPalette.ts の findColors。T56b)から取る: 今の一致は地を塗り、ほかの一致は枠だけにする。
// ターミナルの外観(写しの terminalAppearance)はアプリの外観と違いうる(いつもダーク)ので、画面のトークンからは読まない。

import { findColors, type TerminalAppearance } from "../appearance/terminalPalette";

/** @xterm/addon-search の ISearchDecorationOptions と同じ形(src/logic は @xterm/* を import しない)。 */
export interface FindDecorations {
  readonly matchBorder: string;
  readonly matchOverviewRuler: string;
  readonly activeMatchBackground: string;
  readonly activeMatchBorder: string;
  readonly activeMatchColorOverviewRuler: string;
}

/** ターミナルの外観から、一致の色を作る(@xterm/addon-search は #RRGGBB の形しか受けない)。 */
export function findDecorations(appearance: TerminalAppearance): FindDecorations {
  const { active, match } = findColors(appearance);
  return {
    matchBorder: match,
    matchOverviewRuler: match,
    activeMatchBackground: active,
    activeMatchBorder: active,
    activeMatchColorOverviewRuler: active,
  };
}
