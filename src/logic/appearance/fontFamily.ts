// ターミナルとエディタの本文のフォントの種類(M6 の T56a。ADR-027 の 3)。純粋な関数だけを置く。
//
// 名前は Rust(arin-core の layout/font_family.rs)が検査したもの(引用符・`\`・`;`・`{}`・`()`・`,` などと改行を含まない)が
// 写しの terminalFontFamily で届く。ここは「名前を引用符で囲んだもの + 既定の並び」を作るだけで、名前を書き換えない。
// 名前のフォントが無ければブラウザが次の候補に落ちる(= 既定に戻る)。名前が無ければ既定の並びのまま。
// 二重の防御として、Rust と同じ規則(使えない文字・表示できない文字・長さ)をここでも確かめ、通らない名前は既定の並びにする
// (規則の一致は fontFamily.test.ts が Rust のソースと比べて確かめる)。

/** xterm.js 6.0.0 の既定の fontFamily(OptionsService の既定値。今までのターミナルの見た目)。 */
export const DEFAULT_TERMINAL_FONT_STACK = "monospace";

/** エディタの本文の既定の並び(tokens.css の --font-family-mono と同じ。テストで確かめる)。 */
export const DEFAULT_EDITOR_FONT_STACK = 'ui-monospace, "SF Mono", Menlo, monospace';

/** フォント名の長さの上限(文字数。Rust の MAX_FONT_FAMILY_CHARS と同じ)。 */
export const MAX_FONT_FAMILY_CHARS = 100;

/** CSS の文字列を壊しうる文字(Rust の FORBIDDEN と同じ)。 */
export const FORBIDDEN_FONT_CHARS: readonly string[] = [";", "{", "}", '"', "'", "\\", "(", ")", ",", "<", ">", "/", "*"];

/** 表示できない文字(Rust の text::is_hidden_or_control と同じ。制御文字 C0・DEL・C1 と書式の文字)。 */
function isHiddenOrControl(c: string): boolean {
  const code = c.codePointAt(0) ?? 0;
  return (
    code <= 0x1f ||
    (code >= 0x7f && code <= 0x9f) ||
    (code >= 0x200b && code <= 0x200f) ||
    (code >= 0x202a && code <= 0x202e) ||
    (code >= 0x2066 && code <= 0x2069) ||
    code === 0x2028 ||
    code === 0x2029 ||
    code === 0xfeff
  );
}

/** Rust の検査を通る名前か(空でなく、長さが上限まで、使えない文字・表示できない文字を含まない)。 */
export function isAcceptableFontName(name: string): boolean {
  const chars = [...name];
  return (
    chars.length > 0 &&
    chars.length <= MAX_FONT_FAMILY_CHARS &&
    !chars.some((c) => FORBIDDEN_FONT_CHARS.includes(c) || isHiddenOrControl(c))
  );
}

/** 検査済みの名前の前に置いて、既定の並びにつなぐ。名前が無い・検査を通らなければ既定の並び。 */
export function fontFamilyWith(name: string | null, fallback: string): string {
  return name === null || !isAcceptableFontName(name) ? fallback : `"${name}", ${fallback}`;
}

/** xterm.js の fontFamily。 */
export function terminalFontFamily(name: string | null): string {
  return fontFamilyWith(name, DEFAULT_TERMINAL_FONT_STACK);
}

/** エディタの本文の font-family(:root の --font-family-editor に当てる)。 */
export function editorFontFamily(name: string | null): string {
  return fontFamilyWith(name, DEFAULT_EDITOR_FONT_STACK);
}
