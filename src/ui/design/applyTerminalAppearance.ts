// ターミナルの外観(写しの terminalAppearance。T56b、ADR-027 の 2)を、置き場所の地と文字の色として画面に当てる 1 か所。
// :root の変数を CSSOM の setProperty で上書きする(HTML の差し込みは使わない)。外観の判定はしない(Rust が決めて写しで届ける)。
// xterm.js の配色は TerminalManager がサーフェスへ当てる(ここではない)。

import {
  type TerminalAppearance,
  type TerminalSurfaceToken,
  terminalSurfaceTokens,
} from "../../logic/appearance/terminalPalette";
import type { StyleTarget } from "./applyInterfaceMetrics";

/** ターミナルの外観の地(RGB)と文字の色を、変数を書く先(:root)に書く。 */
export function applyTerminalAppearance(root: StyleTarget, appearance: TerminalAppearance): void {
  for (const [token, value] of Object.entries(terminalSurfaceTokens(appearance)) as [TerminalSurfaceToken, string][]) {
    root.style.setProperty(token, value);
  }
}
