// ターミナルエンジンの抽象(設計書 §5.1、PRD §7 C4)。
// 画面と TerminalManager はこの形だけを知り、xterm.js(src/terminal/xterm/)を直接使わない。
// このファイルは @xterm/* を import しない。src/ipc からは Rust から生成した型だけを使う。

// 描画方式は DOM、全角幅は unicode11 に固定した(M4。ADR-001)。この形は描画方式を知らない。

import type { TerminalId } from "../ipc/generated/TerminalId";
import type { TerminalAppearance } from "../logic/appearance/terminalPalette";

export type { TerminalAppearance, TerminalId };

/** 行・桁数。 */
export interface TerminalSize {
  readonly rows: number;
  readonly cols: number;
}

/** スクロールバックの検索の結果(T61a)。index は今の一致の位置(0 から)。数が多すぎて位置を出せないときは -1。 */
export interface FindResults {
  readonly index: number;
  readonly count: number;
}

/** ターミナル 1 枚ぶんの表示と入出力。1 つの ID に 1 つ。 */
export interface TerminalSurface {
  /** 置き場所に入れる要素。React の管理の外に置き、再描画で作り直さない(ADR-003)。 */
  readonly element: HTMLElement;
  /**
   * PTY の出力を取り込む。取り込みが済んだら、そのバイト数で解決する(流量制御に使う。設計書 §1.3 #3)。
   * 渡した配列は取り込みが済むまで書き換えない。破棄の後は 0 で解決する。
   */
  write(data: Uint8Array): Promise<number>;
  /** キー入力・貼り付けで PTY へ送る文字列を受け取る。 */
  onInput(listener: (data: string) => void): void;
  /**
   * PTY へそのまま送るバイト列を受け取る(xterm.js の onBinary。古い形式のマウスの報告など)。
   * 文字列の各文字の値(0〜255)が 1 バイトを表す。
   */
  onBinary(listener: (data: string) => void): void;
  /**
   * 本人が ⌘ を押しながらリンク(ふつうの文字の http・https の URL か、OSC 8 のリンク)をクリックしたとき、
   * その行き先を受け取る(T61b。ADR-025)。⌘ の無いクリック・ホバーでは呼ばない。開いてよいかは受け取った側(Rust)が決める。
   */
  onOpenLink(listener: (url: string) => void): void;
  /**
   * 本人がこのターミナルの上で検索のキー(表の `terminal.find`。既定 ⌘F)を押したときに受け取る(T61a)。
   * キーは xterm.js に処理させない。
   */
  onFindRequested(listener: () => void): void;
  /**
   * スクロールバックと画面の中で query の次の一致を探し、選んで見える位置へ送る(T61a)。一致の全部を強調する。
   * incremental なら今の一致を広げられる限り広げる(打つたびの検索)。見つかれば true。空の文字列・破棄の後は false。
   */
  findNext(query: string, options?: { readonly incremental?: boolean }): boolean;
  /** 前の一致を探す(findNext と同じ)。 */
  findPrevious(query: string): boolean;
  /** 検索の強調と選択を消す。 */
  clearFind(): void;
  /** 検索の結果(今の位置と数)が変わったときに受け取る。 */
  onFindResults(listener: (results: FindResults) => void): void;
  /** 行・桁数が変わったときに受け取る(FR-043 のリサイズ追従)。 */
  onResize(listener: (cols: number, rows: number) => void): void;
  /**
   * 行・桁数を指定して変える(置き場所の大きさを測らない)。隠しているときも変える。
   * 変われば onResize の受け取り手に届く。隠したまま作ったサーフェスを、表示中のターミナルの寸法で始めるのに使う(設計書 §2.2)。
   */
  resize(size: TerminalSize): void;
  /** 置き場所の大きさに合わせて行・桁数を決め直す。置き場所が画面に無いとき・隠しているときは何もしない。 */
  fit(): void;
  /**
   * 表示と非表示を切り替える(設計書 §5.1、§2.2「非表示のインスタンス」。NFR-009)。作った直後は表示。
   * - false: 要素を隠す(描画は止まる)
   * - true: 要素を戻し、寸法を合わせ直す
   * 隠している間も write は取り込みを続け、取り込みが済んだバイト数で解決する。同じ値で呼んでも何もしない。
   */
  setVisible(visible: boolean): void;
  /**
   * 文字の大きさ(CSS ピクセル)を変える(M4.6。ADR-013 の 3)。
   * 表示中なら当ててから寸法を合わせ直す(置き場所の大きさは変わらないので ResizeObserver は鳴らない)。
   * 隠しているときは覚えるだけにして、表示に戻すとき(setVisible(true))に当ててから寸法を合わせ直す
   * (隠した要素の中では文字の寸法を測れない)。行・桁が変われば onResize の受け取り手に届く。
   * 今と同じ値・破棄の後は何もしない。
   */
  setFontSize(px: number): void;
  /**
   * ターミナルの配色の外観(ライト・ダーク。T56b)を替える。前景・カーソル・選択・ANSI の 16 色・検索の一致の色が替わる。
   * 文字の寸法は変わらないので寸法は合わせ直さない。隠しているときも当てる。今と同じ値・破棄の後は何もしない。
   */
  setAppearance(appearance: TerminalAppearance): void;
  /**
   * 書体の並び(CSS の font-family の値。T56a)を変える。文字の大きさと同じく、表示中なら当ててから寸法を合わせ直し、
   * 隠しているときは覚えておいて表示に戻すときに当てる。今と同じ値・破棄の後は何もしない。
   */
  setFontFamily(fontFamily: string): void;
  /** いまの行・桁数。 */
  size(): TerminalSize;
  /** 選択している文字列。選択が無ければ空文字列。 */
  getSelection(): string;
  /** 選択が変わったときに受け取る(選択を外したときも。ADR-020 の 1)。中身は getSelection で読む。 */
  onSelectionChange(listener: () => void): void;
  /**
   * いま動いているアプリがマウスを使っているか(マウスの報告のモードが有効か。vim の mouse=a など)。
   * 使っているあいだは真ん中クリックと右クリックをアプリに渡す(ADR-020 の 2)。破棄の後は false。
   */
  appOwnsMouse(): boolean;
  /** 画面とスクロールバックの全体を選択する(メニューの「すべてを選択」)。破棄の後は何もしない。 */
  selectAll(): void;
  /**
   * 文字列を貼り付ける。PTY への入力として onInput の受け取り手に届く。
   * 改行を CR にそろえ、ブラケットペーストのモードならその印で囲む(xterm.js の paste)。
   */
  paste(text: string): void;
  /** 入力のフォーカスがこのサーフェスの中にあるか(コピー・ペーストの振り分けに使う。設計書 §9.1)。 */
  hasFocus(): boolean;
  /** 入力のフォーカスをこのサーフェスへ移す。隠しているとき・破棄の後は何もしない。 */
  focus(): void;
  /** 資源を手放す。2 回目以降は何もしない。 */
  dispose(): void;
}

/** サーフェスを作るときの指定。 */
export interface SurfaceOptions {
  /** 初めの文字の大きさ(CSS ピクセル)。無ければエンジンの既定。作ってから変えると最初の寸法の計算をやり直すため、作るときに渡す。 */
  readonly fontSize?: number;
  /** 初めの書体の並び(T56a)。無ければエンジンの既定。 */
  readonly fontFamily?: string;
  /** 初めの配色の外観(T56b)。無ければダーク。 */
  readonly appearance?: TerminalAppearance;
}

/** サーフェスを作るもの。差し替えの単位(PRD §7 C4)。 */
export interface TerminalEngine {
  createSurface(id: TerminalId, options?: SurfaceOptions): TerminalSurface;
}
