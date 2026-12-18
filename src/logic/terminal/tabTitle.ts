// ターミナルのタブ名(タブ・タイルのタイトル。FR-046、計画 T57c)。
//
// 前面でシェル以外が動いていれば、その名前(Rust が整えた文字列。画面は文字として出すだけ)。シェルなら「ターミナル N」。

/** タブ名を決めるのに要る写しの値(TerminalTabSnapshot の一部)。 */
export interface TerminalTitleSource {
  /** 自動の名前(「ターミナル N」)。 */
  readonly label: string;
  /** 前面のプロセス名。シェルが前面・分からないときは null。 */
  readonly processName: string | null;
}

/** タブとタイルに出す名前。 */
export function terminalTitle(tab: TerminalTitleSource): string {
  return tab.processName !== null && tab.processName !== "" ? tab.processName : tab.label;
}
