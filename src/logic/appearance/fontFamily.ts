// ターミナルとエディタの本文のフォントの種類(M6 の T56a。ADR-027 の 3)。純粋な関数だけを置く。
//
// 名前は Rust(arin-core の layout/font_family.rs)が検査したもの(引用符・`\`・`;`・`{}`・`()`・`,` などと改行を含まない)が
// 写しの terminalFontFamily で届く。ここは「名前を引用符で囲んだもの + 既定の並び」を作るだけで、名前を書き換えない。
// 名前のフォントが無ければブラウザが次の候補に落ちる(= 既定に戻る)。名前が無ければ既定の並びのまま。

/** xterm.js 6.0.0 の既定の fontFamily(OptionsService の既定値。今までのターミナルの見た目)。 */
export const DEFAULT_TERMINAL_FONT_STACK = "monospace";

/** エディタの本文の既定の並び(tokens.css の --font-family-mono と同じ。テストで確かめる)。 */
export const DEFAULT_EDITOR_FONT_STACK = 'ui-monospace, "SF Mono", Menlo, monospace';

/** 検査済みの名前の前に置いて、既定の並びにつなぐ。名前が無ければ既定の並び。 */
export function fontFamilyWith(name: string | null, fallback: string): string {
  return name === null ? fallback : `"${name}", ${fallback}`;
}

/** xterm.js の fontFamily。 */
export function terminalFontFamily(name: string | null): string {
  return fontFamilyWith(name, DEFAULT_TERMINAL_FONT_STACK);
}

/** エディタの本文の font-family(:root の --font-family-editor に当てる)。 */
export function editorFontFamily(name: string | null): string {
  return fontFamilyWith(name, DEFAULT_EDITOR_FONT_STACK);
}
