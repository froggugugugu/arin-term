// xterm.js による TerminalEngine の実装(設計書 §5.1 の XtermEngine / XtermSurface)。
// @xterm/* を import してよいのはこのフォルダだけ。Rust との通信(src/ipc)は知らない(設計書 §3.2)。
// 描画は xterm.js の既定の DOM 描画、全角幅は Unicode 11 の幅の表(@xterm/addon-unicode11)に固定する
// (M4 で複数枚を実測して決めた。ADR-001)。

import "@xterm/xterm/css/xterm.css";
import "./XtermEngine.css";

import { FitAddon } from "@xterm/addon-fit";
import { SearchAddon } from "@xterm/addon-search";
import { Unicode11Addon } from "@xterm/addon-unicode11";
import { type ILink, Terminal } from "@xterm/xterm";

import { terminalColors } from "../../logic/appearance/terminalPalette";
import { DEFAULT_SHORTCUT_TABLE } from "../../logic/keys/defaultShortcuts";
import { terminalKeyOwner } from "../../logic/keys/keyOwner";
import { isShiftEnter, newlineInput } from "../../logic/keys/newline";
import type { ShortcutTable } from "../../logic/keys/shortcutTable";
import { findDecorations } from "../../logic/terminal/findDecorations";
import { splitLinkTarget } from "../../logic/terminal/linkHint";
import { type CellText, findUrlRanges } from "../../logic/terminal/urlRanges";
import type {
  FindResults,
  SurfaceOptions,
  TerminalAppearance,
  TerminalEngine,
  TerminalId,
  TerminalSize,
  TerminalSurface,
} from "../engine";

/** スクロールバックの行数(FR-043、PRD C-09 で確定)。 */
export const SCROLLBACK_LINES = 10_000;

/** xterm.js の地の色(完全な透明)。 */
const TRANSPARENT = "#00000000";

/** URL を探すために上下へたどる、折り返しでつながった行の上限(長い出力でホバーのたびに重くしない)。 */
const MAX_LINK_ROWS = 64;

/** 外観の配色を xterm.js のテーマにする(地は透明のまま。置き場所の囲みが塗る。ADR-014 の 2・T56b)。 */
const themeFor = (appearance: TerminalAppearance) => ({ ...terminalColors(appearance), background: TRANSPARENT });

/** リンクを開くのは ⌘ を押しながらのクリックだけ(ほかの修飾キーは問わない)。 */
const isOpenClick = (event: MouseEvent) => event.metaKey;

export interface XtermEngineOptions {
  /**
   * ショートカットの表を返す関数。キーを押すたびに呼び、受け口がメニューの項目・「編集」の項目のキーを xterm.js に処理させない。
   * 既定は src/logic/keys/defaultShortcuts.ts の見本。main.tsx は uiStore の表(起動時に `get_shortcuts` で受け取ったもの)を渡す。
   */
  readonly getShortcuts?: () => ShortcutTable;
}

export class XtermEngine implements TerminalEngine {
  readonly #getShortcuts: () => ShortcutTable;

  constructor(options: XtermEngineOptions = {}) {
    this.#getShortcuts = options.getShortcuts ?? (() => DEFAULT_SHORTCUT_TABLE);
  }

  createSurface(_id: TerminalId, options: SurfaceOptions = {}): TerminalSurface {
    return new XtermSurface(this.#getShortcuts, options);
  }
}

class XtermSurface implements TerminalSurface {
  readonly element: HTMLElement;
  readonly #terminal: Terminal;
  readonly #fitAddon = new FitAddon();
  /** スクロールバックの検索(T61a。@xterm/addon-search)。 */
  readonly #searchAddon = new SearchAddon();
  readonly #findRequestListeners: (() => void)[] = [];
  /** 取り込みの完了を待っている write。破棄のときに 0 で解決する。 */
  readonly #pending = new Set<(bytes: number) => void>();
  #visible = true;
  #disposed = false;
  /** 隠しているあいだに求められた文字の大きさ。表示に戻すときに当てる(ADR-013 の 3)。 */
  #pendingFontSize: number | null = null;
  /** 隠しているあいだに求められた書体の並び(T56a)。表示に戻すときに当てる。 */
  #pendingFontFamily: string | null = null;
  /** いまの配色の外観(T56b。検索の一致の色にも使う)。 */
  #appearance: TerminalAppearance;
  /** ⌘クリックしたリンクの行き先を受け取る(T61b)。 */
  readonly #linkListeners: ((url: string) => void)[] = [];
  /** リンクの上にいるあいだ、行き先を出す小さな札(React の外。xterm.js の要素の中に置く)。 */
  readonly #linkHint: HTMLElement;

  constructor(getShortcuts: () => ShortcutTable, options: SurfaceOptions) {
    // xterm.js の要素を入れる箱。UI はこの箱を置き場所に入れるだけ(ADR-003)。
    // 寸法合わせは箱の大きさを見るので、置き場所いっぱいに広げる。
    this.element = document.createElement("div");
    this.element.style.width = "100%";
    this.element.style.height = "100%";
    this.#appearance = options.appearance ?? "dark";

    // `unicode` の API が proposed 扱いのため allowProposedApi が要る。
    this.#terminal = new Terminal({
      scrollback: SCROLLBACK_LINES,
      allowProposedApi: true,
      // TUI がマウスを取っているあいだも、Option を押しながらのドラッグで文字を選択できるようにする
      // (macOS では既定だと選択を強制する手段が無く、コピーができない)。
      macOptionClickForcesSelection: true,
      // 地は透明にし、置き場所の地(--color-terminal-bg。透過の設定ぶん透かした地)を見せる(ADR-014 の 2)。
      // 透過の値が変わっても xterm.js には何も送らない(CSS の変数だけが変わる)。前景・カーソル・選択・ANSI の 16 色は
      // ターミナルの外観の配色(T56b。src/logic/appearance/terminalPalette.ts)。
      allowTransparency: true,
      theme: themeFor(this.#appearance),
      // 指定が無ければ xterm.js の既定(15。ADR-013 の 1 の既定と同じ)のまま。
      ...(options.fontSize === undefined ? {} : { fontSize: options.fontSize }),
      // 指定が無ければ xterm.js の既定(monospace)のまま(T56a)。
      ...(options.fontFamily === undefined ? {} : { fontFamily: options.fontFamily }),
      // OSC 8 のリンク(T61b。ADR-025)。xterm.js の既定(confirm と window.open)は使わない。表示の文字と行き先が
      // 違いうるので、上にいるあいだ行き先を札に出し、⌘クリックのときだけ行き先を外へ渡す(開いてよいかは Rust が決める)。
      linkHandler: {
        allowNonHttpProtocols: false,
        activate: (event, uri) => this.#activateLink(event, uri),
        hover: (_event, uri) => this.#showLinkHint(uri),
        leave: () => this.#hideLinkHint(),
      },
    });
    this.#terminal.loadAddon(this.#fitAddon);
    this.#terminal.loadAddon(this.#searchAddon);
    this.#terminal.loadAddon(new Unicode11Addon());
    this.#terminal.unicode.activeVersion = "11";
    // 表の受け口がメニューの項目・「編集」の項目のキー(⌘C・⌘V など)は xterm.js に処理させず、取り消しもしない。
    // WKWebView はキーを画面に渡したあと、取り消されていなければメニューの項目へ回し、「編集」の項目は画面の
    // コピー・切り取り・ペーストのイベントになる(設計書 §9.1)。ほかのキー(Ctrl の組み合わせ、Option)は xterm.js の既定のまま。
    // Shift+Enter(ADR-014 の 5)は ESC + CR を送り、xterm.js の既定の処理(CR)はさせない。keypress も止める。
    this.#terminal.attachCustomKeyEventHandler((event) => {
      if (isShiftEnter(event)) {
        const input = newlineInput(event);
        if (input !== null) {
          event.preventDefault();
          this.#terminal.input(input);
        }
        return false;
      }
      const owner = terminalKeyOwner(getShortcuts(), event);
      if (owner === "find") {
        // 検索のキー(表の terminal.find。T61a)。押し下げのときだけ帯を開き、xterm.js には渡さない。
        if (event.type === "keydown") {
          event.preventDefault();
          for (const listener of this.#findRequestListeners) listener();
        }
        return false;
      }
      return owner === "terminal";
    });
    this.#terminal.open(this.element);
    // ふつうの文字の URL(T61b)。折り返しでつながった行をまとめて探す。
    this.#terminal.registerLinkProvider({
      provideLinks: (y, callback) => callback(this.#linksAt(y)),
    });
    this.#linkHint = document.createElement("div");
    // xterm-hover: 札の上のマウスの動きをリンクの判定に回さない(xterm.js の約束)
    this.#linkHint.className = "xterm-hover arin-link-hint";
    this.#linkHint.hidden = true;
    (this.#terminal.element ?? this.element).appendChild(this.#linkHint);
  }

  /** 1 から数えた行 y を含む論理行(折り返しでつながった行)の URL のうち、行 y にかかるもの。 */
  #linksAt(y: number): ILink[] | undefined {
    if (this.#disposed) return undefined;
    const buffer = this.#terminal.buffer.active;
    const row = y - 1;
    if (buffer.getLine(row) === undefined) return undefined;
    let first = row;
    while (first > 0 && row - first < MAX_LINK_ROWS && buffer.getLine(first)?.isWrapped === true) first -= 1;
    let last = row;
    while (last - first < MAX_LINK_ROWS && buffer.getLine(last + 1)?.isWrapped === true) last += 1;
    const rows: CellText[][] = [];
    const cell = buffer.getNullCell();
    for (let r = first; r <= last; r += 1) {
      const line = buffer.getLine(r);
      const cells: CellText[] = [];
      for (let x = 0; line !== undefined && x < line.length; x += 1) {
        const c = line.getCell(x, cell);
        cells.push({ chars: c?.getChars() ?? "", width: c?.getWidth() ?? 1 });
      }
      rows.push(cells);
    }
    const links = findUrlRanges(rows)
      .map((range) => ({
        ...range,
        start: { x: range.start.x, y: range.start.y + first + 1 },
        end: { x: range.end.x, y: range.end.y + first + 1 },
      }))
      .filter((range) => range.start.y <= y && y <= range.end.y)
      .map(
        (range): ILink => ({
          range: { start: range.start, end: range.end },
          text: range.url,
          activate: (event, text) => this.#activateLink(event, text),
          hover: (_event, text) => this.#showLinkHint(text),
          leave: () => this.#hideLinkHint(),
        }),
      );
    return links.length === 0 ? undefined : links;
  }

  /** ⌘クリックなら行き先を受け取り手へ渡す。⌘ の無いクリックは何もしない(選択などは xterm.js の既定のまま)。 */
  #activateLink(event: MouseEvent, url: string): void {
    if (this.#disposed || !isOpenClick(event)) return;
    this.#hideLinkHint();
    for (const listener of this.#linkListeners) listener(url);
  }

  #showLinkHint(url: string): void {
    if (this.#disposed) return;
    // ホストは切らずに全部見せ、切るのはパス以降だけ(OSC 8 の長いサブドメインで本当のドメインを隠されない。ADR-025)
    const { origin, rest } = splitLinkTarget(url);
    const host = document.createElement("span");
    host.className = "arin-link-hint__host";
    host.textContent = origin;
    const path = document.createElement("span");
    path.className = "arin-link-hint__path";
    path.textContent = rest;
    const target = document.createElement("span");
    target.className = "arin-link-hint__url";
    target.replaceChildren(host, path);
    const how = document.createElement("span");
    how.className = "arin-link-hint__how";
    how.textContent = "⌘クリックで開く";
    this.#linkHint.replaceChildren(target, how);
    this.#linkHint.hidden = false;
  }

  #hideLinkHint(): void {
    this.#linkHint.hidden = true;
    this.#linkHint.replaceChildren();
  }

  write(data: Uint8Array): Promise<number> {
    if (this.#disposed) return Promise.resolve(0);
    const bytes = data.byteLength;
    return new Promise((resolve) => {
      const settle = (processed: number) => {
        this.#pending.delete(settle);
        resolve(processed);
      };
      this.#pending.add(settle);
      // コールバックはパーサーが data を取り込み終えたときに呼ばれる。
      this.#terminal.write(data, () => settle(bytes));
    });
  }

  onInput(listener: (data: string) => void): void {
    this.#terminal.onData(listener);
  }

  onBinary(listener: (data: string) => void): void {
    this.#terminal.onBinary(listener);
  }

  onFindRequested(listener: () => void): void {
    this.#findRequestListeners.push(listener);
  }

  findNext(query: string, options: { readonly incremental?: boolean } = {}): boolean {
    if (this.#disposed || query === "") return false;
    return this.#searchAddon.findNext(query, { incremental: options.incremental ?? false, decorations: this.#decorations() });
  }

  findPrevious(query: string): boolean {
    if (this.#disposed || query === "") return false;
    return this.#searchAddon.findPrevious(query, { decorations: this.#decorations() });
  }

  clearFind(): void {
    if (this.#disposed) return;
    this.#searchAddon.clearDecorations();
    this.#terminal.clearSelection();
  }

  onFindResults(listener: (results: FindResults) => void): void {
    this.#searchAddon.onDidChangeResults(({ resultIndex, resultCount }) =>
      listener({ index: resultIndex, count: resultCount }),
    );
  }

  /** 一致の色(ターミナルの外観の配色から。T56b)。 */
  #decorations() {
    return findDecorations(this.#appearance);
  }

  onOpenLink(listener: (url: string) => void): void {
    this.#linkListeners.push(listener);
  }

  onResize(listener: (cols: number, rows: number) => void): void {
    this.#terminal.onResize(({ cols, rows }) => listener(cols, rows));
  }

  resize(size: TerminalSize): void {
    if (this.#disposed) return;
    if (size.rows === this.#terminal.rows && size.cols === this.#terminal.cols) return;
    // 変われば xterm.js が onResize を流す。
    this.#terminal.resize(size.cols, size.rows);
  }

  fit(): void {
    if (this.#disposed || !this.#visible || !this.element.isConnected) return;
    this.#fitAddon.fit();
  }

  setFontSize(px: number): void {
    if (this.#disposed) return;
    if (!this.#visible) {
      // display: none の中では xterm.js が文字の寸法を 0 で測りうるので、表示に戻すまで当てない。
      this.#pendingFontSize = px;
      return;
    }
    this.#pendingFontSize = null;
    this.#applyFontSize(px);
  }

  /** 文字の大きさを当て、置き場所に合わせて行・桁を決め直す(行・桁が変われば onResize が流れる)。 */
  #applyFontSize(px: number): void {
    if (this.#terminal.options.fontSize === px) return;
    this.#terminal.options.fontSize = px;
    this.fit();
  }

  setFontFamily(fontFamily: string): void {
    if (this.#disposed) return;
    if (!this.#visible) {
      // 文字の大きさと同じく、display: none の中では文字の寸法を測れないので表示に戻すまで当てない。
      this.#pendingFontFamily = fontFamily;
      return;
    }
    this.#pendingFontFamily = null;
    this.#applyFontFamily(fontFamily);
  }

  /** 書体を当て、置き場所に合わせて行・桁を決め直す(行・桁が変われば onResize が流れる)。 */
  #applyFontFamily(fontFamily: string): void {
    if (this.#terminal.options.fontFamily === fontFamily) return;
    this.#terminal.options.fontFamily = fontFamily;
    this.fit();
  }

  setAppearance(appearance: TerminalAppearance): void {
    if (this.#disposed || this.#appearance === appearance) return;
    this.#appearance = appearance;
    // テーマを替えると xterm.js が描き直す(隠しているあいだは、表示に戻したときに描く)。文字の寸法は変わらない。
    this.#terminal.options.theme = themeFor(appearance);
  }

  setVisible(visible: boolean): void {
    if (this.#disposed || this.#visible === visible) return;
    this.#visible = visible;
    if (visible) {
      this.element.style.display = "";
      const pending = this.#pendingFontSize;
      this.#pendingFontSize = null;
      if (pending !== null) this.#applyFontSize(pending);
      const pendingFamily = this.#pendingFontFamily;
      this.#pendingFontFamily = null;
      if (pendingFamily !== null) this.#applyFontFamily(pendingFamily);
      this.fit();
    } else {
      // 要素を隠すと、xterm.js は画面に出ていないことを IntersectionObserver で知り、描画を止める
      // (取り込みは続け、表示に戻ったときに全体を描き直す。xterm.js 6.0.0 の RenderService の _isPaused)。
      // DOM の描画で手放すものはそれだけ(行の要素は数十個で、描画を止めれば処理はしない)。
      this.element.style.display = "none";
    }
  }

  size(): TerminalSize {
    return { rows: this.#terminal.rows, cols: this.#terminal.cols };
  }

  getSelection(): string {
    if (this.#disposed) return "";
    return this.#terminal.getSelection();
  }

  onSelectionChange(listener: () => void): void {
    this.#terminal.onSelectionChange(listener);
  }

  appOwnsMouse(): boolean {
    if (this.#disposed) return false;
    return this.#terminal.modes.mouseTrackingMode !== "none";
  }

  selectAll(): void {
    if (this.#disposed) return;
    this.#terminal.selectAll();
  }

  paste(text: string): void {
    if (this.#disposed) return;
    // 改行の CR へのそろえと、ブラケットペーストのモード(DECSET 2004)のときの囲みは xterm.js が行う。
    this.#terminal.paste(text);
  }

  hasFocus(): boolean {
    const active = this.element.ownerDocument.activeElement;
    return !this.#disposed && active !== null && this.element.contains(active);
  }

  focus(): void {
    if (this.#disposed || !this.#visible) return;
    this.#terminal.focus();
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    // 取り込み前に破棄した分は、取り込まれなかったものとして 0 で返す(待ち続けさせない)。
    for (const settle of [...this.#pending]) settle(0);
    // アドオンと onData・onResize の購読も、端末の破棄でまとめて外れる。
    this.#terminal.dispose();
    this.element.remove();
  }
}
