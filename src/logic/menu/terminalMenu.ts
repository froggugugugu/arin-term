// ターミナルの右クリックのメニュー(ADR-020 の 3)。DOM を使わない純粋な関数。

/** クリップボードと選択の操作(TerminalManager が実行する)。 */
export type TerminalMenuCommand = "copy" | "paste" | "select-all";

/** メニューで選べる操作。「新規ターミナル」は置き場所の部品が呼び出し側へ渡す(TerminalManager は実行しない)。 */
export type TerminalMenuChoice = TerminalMenuCommand | "new-terminal";

/** メニューの 1 行(src/ui/menu/ContextMenu.tsx の ContextMenuEntry と同じ形)。 */
export type TerminalMenuEntry =
  | {
      readonly kind: "command";
      readonly label: string;
      readonly command: TerminalMenuChoice;
      readonly enabled: boolean;
    }
  | { readonly kind: "separator" };

/**
 * メニューを組み立てる。選択が無ければ「コピー」を選べなくする(macOS と同じく出したまま薄くする)。
 * `canAddTerminal` を渡すと、末尾に区切りと「新規ターミナル」を足す(偽なら薄くする。見つからないプロジェクトなど)。
 * 渡さなければ足さない(開く先のプロジェクトが無いターミナル)。
 */
export function buildTerminalMenu(hasSelection: boolean, canAddTerminal?: boolean): readonly TerminalMenuEntry[] {
  const entries: TerminalMenuEntry[] = [
    { kind: "command", label: "コピー", command: "copy", enabled: hasSelection },
    { kind: "command", label: "ペースト", command: "paste", enabled: true },
    { kind: "separator" },
    { kind: "command", label: "すべてを選択", command: "select-all", enabled: true },
  ];
  if (canAddTerminal === undefined) return entries;
  return [
    ...entries,
    { kind: "separator" },
    { kind: "command", label: "新規ターミナル", command: "new-terminal", enabled: canAddTerminal },
  ];
}
