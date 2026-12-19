// エディタの本文の書体(設定のフォントの種類。写しの terminalFontFamily。T56a、ADR-027 の 3)を画面に当てる 1 か所。
// :root の --font-family-editor を CSSOM の setProperty で上書きする(HTML の差し込みは使わない)。名前は Rust が検査済みで、
// 並びは src/logic/appearance/fontFamily.ts の純粋な関数が作る。ターミナルは TerminalManager が xterm.js へ当てる。

import { editorFontFamily } from "../../logic/appearance/fontFamily";
import type { StyleTarget } from "./applyInterfaceMetrics";

/** エディタの本文の書体を、変数を書く先(:root)に書く。名前が無ければ既定の等幅の並び。 */
export function applyEditorFont(root: StyleTarget, name: string | null): void {
  root.style.setProperty("--font-family-editor", editorFontFamily(name));
}
