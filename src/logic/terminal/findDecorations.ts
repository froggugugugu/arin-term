// ターミナルの検索(T61a)の一致の色。純粋な関数。
// 色はトークン(tokens.css)から読む: 今の一致は --color-highlight で塗り、ほかの一致は --color-focus の枠だけにする
// (ターミナルの地は常に暗く、ライトのトークンの淡い地の色では文字が読めないため、地は塗らない)。
// @xterm/addon-search は #RRGGBB の形しか受けないので、読めない値は既定(ダークのトークンの値)にする。

/** @xterm/addon-search の ISearchDecorationOptions と同じ形(src/logic は @xterm/* を import しない)。 */
export interface FindDecorations {
  readonly matchBorder: string;
  readonly matchOverviewRuler: string;
  readonly activeMatchBackground: string;
  readonly activeMatchBorder: string;
  readonly activeMatchColorOverviewRuler: string;
}

const HEX = /^#[0-9a-f]{6}$/iu;
const FALLBACK_ACTIVE = "#2f6fde";
const FALLBACK_MATCH = "#4c9bff";

const hexOr = (value: string, fallback: string) => {
  const trimmed = value.trim();
  return HEX.test(trimmed) ? trimmed : fallback;
};

/** readToken(CSS の変数の名前)→ 値 から、一致の色を作る。 */
export function findDecorations(readToken: (name: string) => string): FindDecorations {
  const active = hexOr(readToken("--color-highlight"), FALLBACK_ACTIVE);
  const match = hexOr(readToken("--color-focus"), FALLBACK_MATCH);
  return {
    matchBorder: match,
    matchOverviewRuler: match,
    activeMatchBackground: active,
    activeMatchBorder: active,
    activeMatchColorOverviewRuler: active,
  };
}
