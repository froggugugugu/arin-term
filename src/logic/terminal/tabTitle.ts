// ターミナルのタブ名(タブ・タイルのタイトル。FR-046、計画 T57c)。
//
// 手で付けた名前(T57d)があればそれを先に出す。無ければ、前面でシェル以外が動いていればその名前(Rust が整えた文字列。
// 画面は文字として出すだけ)。シェルなら「ターミナル N」。

/** タブ名を決めるのに要る写しの値(TerminalTabSnapshot の一部)。 */
export interface TerminalTitleSource {
  /** 手で付けた名前、無ければ自動の名前(「ターミナル N」)。 */
  readonly label: string;
  /** label が手で付けた名前か(T57d)。 */
  readonly customLabel: boolean;
  /** 前面のプロセス名。シェルが前面・分からないときは null。 */
  readonly processName: string | null;
}

/** タブとタイルに出す名前。 */
export function terminalTitle(tab: TerminalTitleSource): string {
  if (tab.customLabel) return tab.label;
  return tab.processName !== null && tab.processName !== "" ? tab.processName : tab.label;
}
