// ターミナルの配色(M6 の T56b。ADR-027 の 2)。純粋な値と関数だけを置く。
//
// どちらの外観の組を使うかは Rust が決めて写しの terminalAppearance で届ける(配色の設定「テーマに合わせる・いつもダーク」と
// アプリの外観から。画面は外観を自分で判定しない。ADR-016 の「画面の CSS・JS に切替を書かない」)。
// - ダーク: M6 までの見た目(xterm.js の既定の色)のまま
// - ライト: 明るい地に暗い文字。ANSI の 16 色は、明るい地(白と、透過で少し沈んだ #ececec)に対してどれもコントラスト比 4.5 以上
//   (テストで確かめる)。白(7)・明るい白(15)も地の上で読める灰にする。Apple の Terminal の「Basic」のような落ち着いた調子
// 地は xterm.js では透明にし(ADR-014 の 2)、置き場所の囲み(.terminal-area__panel・.tile__body)が塗る。その色は
// terminalSurfaceTokens が :root の変数にする(src/ui/design/applyTerminalAppearance.ts が当てる)。

/** ターミナルの外観(写しの terminalAppearance。Rust の `Appearance` と同じ値。src/ui・src/terminal/xterm が src/ipc を読まずに使える)。 */
export type TerminalAppearance = "light" | "dark";

/** xterm.js の ITheme のうち、ここで決める色(src/logic は @xterm/* を import しない)。値は `#rrggbb` か `#rrggbbaa`。 */
export interface TerminalColors {
  readonly foreground: string;
  readonly cursor: string;
  readonly cursorAccent: string;
  readonly selectionBackground: string;
  readonly black: string;
  readonly red: string;
  readonly green: string;
  readonly yellow: string;
  readonly blue: string;
  readonly magenta: string;
  readonly cyan: string;
  readonly white: string;
  readonly brightBlack: string;
  readonly brightRed: string;
  readonly brightGreen: string;
  readonly brightYellow: string;
  readonly brightBlue: string;
  readonly brightMagenta: string;
  readonly brightCyan: string;
  readonly brightWhite: string;
}

/** ANSI の 16 色の名前(0〜15 の順)。 */
export const ANSI_COLOR_NAMES = [
  "black",
  "red",
  "green",
  "yellow",
  "blue",
  "magenta",
  "cyan",
  "white",
  "brightBlack",
  "brightRed",
  "brightGreen",
  "brightYellow",
  "brightBlue",
  "brightMagenta",
  "brightCyan",
  "brightWhite",
] as const satisfies readonly (keyof TerminalColors)[];

/** ダーク: xterm.js 6.0.0 の既定の色(M6 までの見た目。ThemeService・DEFAULT_ANSI_COLORS)。 */
const DARK: TerminalColors = {
  foreground: "#ffffff",
  cursor: "#ffffff",
  cursorAccent: "#000000",
  selectionBackground: "#ffffff4d",
  black: "#2e3436",
  red: "#cc0000",
  green: "#4e9a06",
  yellow: "#c4a000",
  blue: "#3465a4",
  magenta: "#75507b",
  cyan: "#06989a",
  white: "#d3d7cf",
  brightBlack: "#555753",
  brightRed: "#ef2929",
  brightGreen: "#8ae234",
  brightYellow: "#fce94f",
  brightBlue: "#729fcf",
  brightMagenta: "#ad7fa8",
  brightCyan: "#34e2e2",
  brightWhite: "#eeeeec",
};

/** ライト: 明るい地の上で読める落ち着いた色。文字は画面のライトの文字色(#1d1d1f)と同じ。 */
const LIGHT: TerminalColors = {
  foreground: "#1d1d1f",
  cursor: "#1d1d1f",
  cursorAccent: "#ffffff",
  selectionBackground: "#0a64d840",
  black: "#1d1d1f",
  red: "#c41a16",
  green: "#18722b",
  yellow: "#7d5800",
  blue: "#0b4fc4",
  magenta: "#9b2393",
  cyan: "#0e6d78",
  white: "#636366",
  brightBlack: "#545458",
  brightRed: "#c8321f",
  brightGreen: "#1f7a36",
  brightYellow: "#876200",
  brightBlue: "#1d5fd6",
  brightMagenta: "#a8329e",
  brightCyan: "#127682",
  brightWhite: "#48484a",
};

/** 外観ごとのターミナルの色。 */
export function terminalColors(appearance: TerminalAppearance): TerminalColors {
  return appearance === "light" ? LIGHT : DARK;
}

/** ライトの地(コントラストを確かめる相手)。白と、透過の設定で下が透けて少し沈んだときの目安。 */
export const LIGHT_BACKGROUNDS = ["#ffffff", "#ececec"] as const;

/** 置き場所の地と文字の CSS の変数(:root に当てる)。地の RGB は tokens.css の `rgba(var(--terminal-bg-rgb), …)` で受ける。 */
export const TERMINAL_SURFACE_TOKEN_DEFAULTS = {
  "--terminal-bg-rgb": "0, 0, 0",
  "--color-terminal-fg": "#ffffff",
} as const;

export type TerminalSurfaceToken = keyof typeof TERMINAL_SURFACE_TOKEN_DEFAULTS;

/** 外観ごとの置き場所の地(RGB)と文字の色。ダークは tokens.css の既定と同じ(テストで確かめる)。 */
export function terminalSurfaceTokens(appearance: TerminalAppearance): Readonly<Record<TerminalSurfaceToken, string>> {
  return appearance === "light"
    ? { "--terminal-bg-rgb": "255, 255, 255", "--color-terminal-fg": LIGHT.foreground }
    : TERMINAL_SURFACE_TOKEN_DEFAULTS;
}

/** 検索(T61a)の一致の色。@xterm/addon-search の ISearchDecorationOptions と同じ形。値は `#rrggbb` だけ。 */
export interface FindColors {
  /** 今の一致の地(文字は前景のまま。地は文字と 4.5 以上の差)。 */
  readonly active: string;
  /** ほかの一致の枠。 */
  readonly match: string;
}

/** 外観ごとの検索の一致の色。ダークは M6 の T61a の色(ダークのトークンの値)、ライトは淡い青の地と濃い青の枠。 */
export function findColors(appearance: TerminalAppearance): FindColors {
  return appearance === "light" ? { active: "#b3d4ff", match: "#0a64d8" } : { active: "#2f6fde", match: "#4c9bff" };
}
