// ターミナルの ID とサーフェスの対応と、サーフェスと Rust の配線(設計書 §5.1、§7.1「ターミナルの入出力」)。
//
// - 1 つの ID に 1 つのサーフェスを持ち続ける。非表示のあいだも破棄しない(設計書 §1.3 #4)。
//   破棄するのは呼び出し側が dispose を呼んだときだけ
// - 出力: チャネル → surface.write → 取り込みが済んだ量を ack_terminal_output で返す(流量制御)
// - 入力: surface.onInput → write_terminal。寸法: surface.onResize → resize_terminal。
//   どちらもターミナルごとに直列に送る(前の送信の応答を待ってから次を送る)。Rust はコマンドごとに別のスレッドで動き、
//   PTY のロックは来た順を保証しないので、並行に送ると "a"→"b" が "ba" で届きうる。送信中に来た入力は連結し、
//   寸法は最新だけを次の 1 回で送る(src/logic/serialSender.ts)。入力と寸法のあいだの順序は保たない
// - シェルが終わった(写しの状態が exited / failed)ターミナルには入力も寸法も送らない(setStatus で伝える)
// - 置き場所(TerminalHost)への要素の付け外しもここで行い、React には要素を管理させない(ADR-003)
// - コピー・ペースト: 画面のイベント → handleClipboard → フォーカスのあるサーフェスの選択の取得・貼り付け(§9.1)
// - メニューの「すべてを選択」: menu-command イベント → handleMenuCommand → フォーカスのあるサーフェスの全選択
// - 選択と真ん中クリック(ADR-020 の 1・2): 選択が変わるたびに、選んだ文字列を全ターミナルで共通の 1 つの入れ物に持つ
//   (システムのクリップボードには書かない)。真ん中クリックでクリックしたターミナルに貼る。設定が OFF なら持たない
// - 右クリックのメニュー(ADR-020 の 3): コピーはクリップボードに書き、ペーストはクリップボードを読んで貼る(Rust を通す)
// - スクロールバックの検索(T61a): 検索のキー(表の terminal.find)はそのターミナルの受け取り手(onFindRequested。
//   置き場所の部品が帯を開く)へ届ける。次・前・消すはそのターミナルのサーフェスへ渡す
// - リンク(T61b。ADR-025): ⌘クリックしたリンクの行き先を options.openLink へ渡す(開いてよいかは Rust が決める)
// - バイト列の入力: surface.onBinary → write_terminal_bytes。文字列の入力と同じ直列の列に入れる(順序を保つ)
// - 写しとの同期(M2): retain で写しから消えたターミナルを破棄する(タブを閉じた・シェルが終わってタブが閉じた。
//   状態は exited を経ずに消えることがある)。present で見えるターミナルの並び(タブ表示は 1 枚、タイル表示は
//   表示中のページのタイル。M4 の T47d)と、隠して取り込みだけ続けるターミナルを伝える(FR-042・FR-052、NFR-009)。
//   隠したまま作ったサーフェスは、最後に表示していたターミナルの寸法で接続する(設計書 §2.2、M4 の【仮定】17)
// - 文字の大きさ(M4.6。ADR-013 の 3): setFontSize で全サーフェスへ当てる。続けて変わったら 1 フレームにまとめ、
//   最後の値だけを当てる。表示中は当ててから寸法を合わせ直し(行・桁が変われば寸法を送る)、隠しているものは
//   表示に戻すときに当てる(サーフェスの仕事)。新しく作るサーフェスは求められた大きさで作る。接続は切らない
//
// エンジンと通信は外から受け取る。本物は src/terminal/xterm/ と src/ipc/tauri.ts、
// テストでは src/test/fakeTerminalEngine.ts と src/test/fakeIpc.ts を渡す。

import type { ArinIpc, OutputSubscription } from "../ipc/client";
import { createCoalescer, type Coalescer, type Schedule } from "../logic/coalesce";
import { terminalFontFamily } from "../logic/appearance/fontFamily";
import { describeError } from "../logic/describeError";
import { type ClipboardFocus, type ClipboardKind, routeClipboard } from "../logic/keys/clipboard";
import { type MenuCommand, routeMenuCommand } from "../logic/keys/menuCommand";
import type { TerminalMenuCommand } from "../logic/menu/terminalMenu";
import { arinTakesMouse, middleClickAction } from "../logic/terminal/mouseRouting";
import { createSerialSender, INPUT_QUEUE_LIMIT, latest, type SerialSender } from "../logic/serialSender";
import type { TerminalStatus } from "../ipc/generated/TerminalStatus";
import type {
  FindResults,
  TerminalAppearance,
  TerminalEngine,
  TerminalId,
  TerminalSize,
  TerminalSurface,
} from "./engine";
import { binaryToBytes, type InputBatch, inputBatchMerger } from "./inputQueue";

/** 画面のコピー・ペーストのイベントの clipboardData のうち、使う部分(DataTransfer はこの形を満たす)。 */
export interface ClipboardText {
  getData(format: string): string;
  setData(format: string, data: string): void;
}

const TEXT_FORMAT = "text/plain";

/** ターミナルが使う Rust の操作(ArinIpc の一部)。 */
export type TerminalBackend = Pick<
  ArinIpc,
  | "connectTerminal"
  | "writeTerminal"
  | "writeTerminalBytes"
  | "ackTerminalOutput"
  | "resizeTerminal"
  | "writeClipboardText"
  | "readClipboardText"
>;

/** 右クリックしたときにメニューを出すなら、その中身を決める様子。 */
export interface TerminalMenuContext {
  /** 開いたときの選択(無ければ空)。「コピー」はこれを書く(選ぶまでに出力で選択が外れても失わない)。 */
  readonly selection: string;
}

/** サーフェスの要素を入れる置き場所(TerminalHost の要素)。 */
export interface TerminalSlot {
  appendChild(element: HTMLElement): unknown;
  removeChild(element: HTMLElement): unknown;
}

export interface TerminalManagerOptions {
  /** 接続・入出力の失敗の報告先。既定は console.error。 */
  reportError?: (message: string) => void;
  /**
   * 次のフレームに 1 回だけ実行する予約(文字の大きさの変更をまとめる)。取り消す関数を返す。
   * 既定は requestAnimationFrame(無い環境では setTimeout)。テストでは手で流す偽物を渡す。
   */
  scheduleFrame?: Schedule;
  /**
   * 本人が ⌘クリックしたリンクの行き先を渡す先(T61b。ADR-025)。main.tsx が actions.openUrl をつなぐ
   * (Rust が確かめてから既定のブラウザで開き、拒んだら知らせを出す)。渡さなければ何もしない。
   */
  openLink?: (url: string) => void;
}

/** 既定のフレームの予約。 */
const defaultScheduleFrame: Schedule = (run) => {
  if (typeof globalThis.requestAnimationFrame === "function") {
    const handle = globalThis.requestAnimationFrame(() => run());
    return () => globalThis.cancelAnimationFrame(handle);
  }
  const handle = setTimeout(run, 16);
  return () => clearTimeout(handle);
};

type ConnectionState = "idle" | "connecting" | "connected";

interface Entry {
  readonly id: TerminalId;
  readonly surface: TerminalSurface;
  state: ConnectionState;
  /** 接続中・接続済みのときの受け取り。 */
  subscription: OutputSubscription | null;
  /** 接続中の connect が返す Promise(二重の接続で同じものを返す)。 */
  connecting: Promise<void> | null;
  /**
   * 入力(文字列とバイト列)の送信。接続の応答を待つあいだと送信中に来た入力を、上限(INPUT_QUEUE_LIMIT)まで
   * 来た順に連結して溜める。
   */
  readonly input: SerialSender<InputBatch>;
  /** 寸法の送信。送信中に来たら最新だけを残す。 */
  readonly resize: SerialSender<TerminalSize>;
  /** 最後に Rust へ伝えた寸法。 */
  sentSize: TerminalSize | null;
  /** いま要素を入れている置き場所。 */
  slot: TerminalSlot | null;
  /** 表示しているか(setVisible で最後に伝えた値。作った直後は表示)。 */
  visible: boolean;
  /**
   * present で隠したまま接続することにしたが、まだ接続していない(表示中のターミナルの寸法が分かるまで待つ)。
   * 表示に変わったら、置き場所に入れた・寸法を合わせたときに接続する。
   */
  wantsConnect: boolean;
  /** present が接続を始めたか(写しが届くたびに試し直さないため)。 */
  autoConnected: boolean;
  disposed: boolean;
}

const sameSize = (a: TerminalSize, b: TerminalSize) => a.rows === b.rows && a.cols === b.cols;

/** ID ごとの受け取り手の集まりに足し、外す関数を返す(空になったら ID ごと外す)。 */
function addListener<L>(map: Map<TerminalId, Set<L>>, id: TerminalId, listener: L): () => void {
  const set = map.get(id) ?? new Set<L>();
  set.add(listener);
  map.set(id, set);
  return () => {
    set.delete(listener);
    if (set.size === 0 && map.get(id) === set) map.delete(id);
  };
}

export class TerminalManager {
  readonly #engine: TerminalEngine;
  readonly #backend: TerminalBackend;
  readonly #reportError: (message: string) => void;
  readonly #openLink: ((url: string) => void) | undefined;
  readonly #entries = new Map<TerminalId, Entry>();
  /** 写しで伝えられた状態の種類(サーフェスを作る前に伝えられたものも持つ)。 */
  readonly #statuses = new Map<TerminalId, TerminalStatus["kind"]>();
  /** present で伝えられた表示中のターミナルの並び。present を使わない(検証画面)なら空のまま。 */
  #shown = new Set<TerminalId>();
  /** 最後に表示していたターミナルの寸法。隠したまま作るサーフェスをこの寸法で始める。 */
  #lastShownSize: TerminalSize | null = null;
  /** 全サーフェスに当てた文字の大きさ。まだ一度も指定が無ければ null(エンジンの既定)。 */
  #appliedFontSize: number | null = null;
  /** 求められた文字の大きさ(次のフレームで当てる)。新しく作るサーフェスはこの大きさで作る。 */
  #requestedFontSize: number | null = null;
  readonly #fontSizeFrame: Coalescer;
  /** 書体の並び(写しの terminalFontFamily から作る。T56a)。null はエンジンの既定。 */
  #fontFamily: string | null = null;
  /** 配色の外観(写しの terminalAppearance。T56b)。写しが届く前はダーク。 */
  #appearance: TerminalAppearance = "dark";
  /** 選択して真ん中クリックで貼り付けるか(写しの middleClickPaste。ADR-020 の 4)。既定は ON。 */
  #middleClickPaste = true;
  /** 最後に選んだ文字列(全ターミナルで共通。選択を外しても残す)。無ければ空。 */
  #selectionBuffer = "";
  /** ターミナルごとの、検索のキーの受け取り手(T61a)。 */
  readonly #findRequestListeners = new Map<TerminalId, Set<() => void>>();
  /** ターミナルごとの、検索の結果の受け取り手(T61a)。 */
  readonly #findResultListeners = new Map<TerminalId, Set<(results: FindResults) => void>>();

  constructor(engine: TerminalEngine, backend: TerminalBackend, options: TerminalManagerOptions = {}) {
    this.#engine = engine;
    this.#backend = backend;
    this.#reportError = options.reportError ?? ((message) => console.error(message));
    this.#openLink = options.openLink;
    this.#fontSizeFrame = createCoalescer(() => this.#applyFontSize(), options.scheduleFrame ?? defaultScheduleFrame);
  }

  /** 持っているサーフェスの数。 */
  get size(): number {
    return this.#entries.size;
  }

  /** ID のサーフェスを返す。無ければ undefined。 */
  get(id: TerminalId): TerminalSurface | undefined {
    return this.#entries.get(id)?.surface;
  }

  /** ID のサーフェスを返す。無ければエンジンで作り、入力と寸法の受け取り手を付けて覚える。同じ ID で二重に作らない。 */
  getOrCreate(id: TerminalId): TerminalSurface {
    return this.#entry(id).surface;
  }

  /**
   * サーフェスの要素を置き場所に入れ、寸法を合わせ、まだなら接続する。外す関数を返す。
   * 外す関数は要素を置き場所から出すだけで、ターミナルの破棄も切断もしない(部品の付け外しで作り直さない)。
   */
  attach(id: TerminalId, slot: TerminalSlot): () => void {
    const entry = this.#entry(id);
    if (entry.slot !== slot) {
      entry.slot?.removeChild(entry.surface.element);
      slot.appendChild(entry.surface.element);
      entry.slot = slot;
    }
    entry.surface.fit();
    void this.connect(id);
    return () => {
      if (entry.slot !== slot) return;
      slot.removeChild(entry.surface.element);
      entry.slot = null;
    };
  }

  /**
   * 置き場所の大きさに合わせて行・桁を決め直す。変われば寸法のコマンドが送られる。
   * 隠したまま接続を待たせていたターミナルが表示に変わっていれば、合わせた寸法で接続する。
   */
  fit(id: TerminalId): void {
    const entry = this.#entries.get(id);
    if (entry === undefined) return;
    entry.surface.fit();
    if (entry.wantsConnect && entry.visible) void this.connect(id);
  }

  /**
   * 表示と非表示を切り替える(設計書 §2.2「非表示のインスタンス」)。隠すとサーフェスは描画の資源を手放す。
   * 表示に戻したら寸法を合わせ直す(隠している間に置き場所の大きさが変わっていてもよいように)。
   * 隠している間も出力は取り込み続け、処理済みの量を Rust へ返す(接続も切らない)。
   * 持っていない ID なら何もしない。
   */
  setVisible(id: TerminalId, visible: boolean): void {
    const entry = this.#entries.get(id);
    if (entry === undefined) return;
    entry.visible = visible;
    entry.surface.setVisible(visible);
    if (visible) {
      entry.surface.fit();
      this.#noteShownSize(entry);
    }
  }

  /**
   * 写しにあるターミナルだけを残す(main.tsx が写しの更新ごとに呼ぶ)。無いものはサーフェスを破棄し、出力の受け取りをやめる。
   * タブを閉じたときと、シェルが終わってタブが閉じたときに消える(状態は exited を経ずに消えることがある)。
   * 破棄の失敗は報告して、残りの破棄を続ける。
   */
  retain(ids: Iterable<TerminalId>): void {
    const keep = new Set(ids);
    for (const id of [...this.#entries.keys()]) {
      if (keep.has(id)) continue;
      try {
        this.dispose(id);
      } catch (cause) {
        this.#reportError(`ターミナル ${id} を破棄できなかった: ${describeError(cause)}`);
      }
    }
    for (const id of [...this.#statuses.keys()]) {
      if (!keep.has(id)) this.#statuses.delete(id);
    }
    for (const id of [...this.#shown]) {
      if (!keep.has(id)) this.#shown.delete(id);
    }
  }

  /**
   * 見えるターミナルの並び(0〜9 枚。タブ表示と拡大中は 1 枚、タイル表示は表示中のページのタイル)と、
   * 隠したまま出力を取り込み続けるターミナルを伝える(FR-042・FR-052、NFR-009。写しの更新ごとに
   * src/state/terminalSync.ts が呼ぶ)。並びが前と同じなら何もしない。
   * - 先に隠すものを隠してから、見えるものを表示に戻す(描画を先に止める。WebGL 描画を比べていたときに決めた順で、
   *   DOM 描画に固定した T50b でも動きを変えないために保つ)
   * - 隠すもの: 表示していれば隠す(描画の資源を手放す。出力の取り込みと処理済みの通知は続け、接続は切らない)。
   *   サーフェスが無ければ隠したまま作り、接続する(1 回だけ試す)。接続の寸法は最後に表示していたターミナル
   *   (タイル表示ならタイル)の寸法。表示中のターミナルがまだ寸法を決めていなければ、決まるまで接続を待たせる。
   *   表示中が無く寸法も分からなければ、エンジンの既定の寸法で接続する
   * - 見えるもの: 隠していれば表示に戻す。置き場所に入れるのと寸法の合わせ直しは TerminalHost(attach と fit)が行い、
   *   行・桁が変わったものだけ寸法を送る(ターミナルごとの直列の送信。送信中に変わったら最新だけを次に送る)。
   *   まだサーフェスが無ければ作らない(TerminalHost の attach が表示のまま作り、その置き場所の寸法で接続する)
   *
   * 置き場所の部品への約束: 隠したターミナルの置き場所は DOM から外す(表示に戻すときの寸法合わせは、
   * 新しい置き場所に入れたときに行う。隠したままの置き場所に残すと、大きさ 0 の置き場所で寸法を測りうる)。
   */
  present(shown: readonly TerminalId[], background: readonly TerminalId[]): void {
    this.#shown = new Set(shown);
    for (const id of background) {
      if (this.#shown.has(id)) continue;
      const entry = this.#entries.get(id) ?? this.#entry(id, { visible: false });
      if (entry.visible) this.setVisible(id, false);
    }
    for (const id of this.#shown) {
      const entry = this.#entries.get(id);
      if (entry !== undefined && !entry.visible) this.setVisible(id, true);
    }
    for (const id of background) {
      const entry = this.#entries.get(id);
      if (this.#shown.has(id) || entry === undefined || entry.autoConnected) continue;
      entry.autoConnected = true;
      void this.connect(id);
    }
  }

  /**
   * 全ターミナルの文字の大きさ(CSS ピクセル)を変える(写しの更新ごとに src/state/terminalSync.ts が呼ぶ)。
   * 次のフレームでまとめて当てる(続けて呼ばれたら最後の値だけ)。今と同じ大きさなら何もしない。
   * 表示中のものは寸法を合わせ直し、行・桁が変われば寸法を送る。最後に表示していた寸法も新しい大きさのものに替える。
   */
  setFontSize(px: number): void {
    if (px === (this.#requestedFontSize ?? this.#appliedFontSize)) return;
    this.#requestedFontSize = px;
    this.#fontSizeFrame.request();
  }

  #applyFontSize(): void {
    const px = this.#requestedFontSize;
    this.#requestedFontSize = null;
    if (px === null || px === this.#appliedFontSize) return;
    this.#appliedFontSize = px;
    for (const entry of this.#entries.values()) {
      if (entry.disposed) continue;
      entry.surface.setFontSize(px);
      this.#noteShownSize(entry);
    }
  }

  /**
   * 全ターミナルの書体を替える(写しの更新ごとに src/state/terminalSync.ts が写しの名前で呼ぶ。T56a)。名前は Rust が検査済みで、
   * 並びは src/logic/appearance/fontFamily.ts が作る(無い名前ならブラウザが次の候補に落ちる)。null は既定。
   * 文字の大きさと同じく、表示中のものは寸法を合わせ直して行・桁が変われば寸法を送り、隠しているものは表示に戻すときに当てる。
   * 新しく作るサーフェスもこの書体で作る。今と同じなら何もしない。
   */
  setFontFamily(name: string | null): void {
    const fontFamily = name === null ? null : terminalFontFamily(name);
    if (fontFamily === this.#fontFamily) return;
    this.#fontFamily = fontFamily;
    const value = fontFamily ?? terminalFontFamily(null);
    for (const entry of this.#entries.values()) {
      if (entry.disposed) continue;
      entry.surface.setFontFamily(value);
      this.#noteShownSize(entry);
    }
  }

  /**
   * 全ターミナルの配色の外観を替える(写しの更新ごとに src/state/terminalSync.ts が呼ぶ。T56b)。隠しているものにも当てる
   * (文字の寸法は変わらないので寸法は送らない)。新しく作るサーフェスもこの外観で作る。今と同じなら何もしない。
   */
  setAppearance(appearance: TerminalAppearance): void {
    if (appearance === this.#appearance) return;
    this.#appearance = appearance;
    for (const entry of this.#entries.values()) {
      if (!entry.disposed) entry.surface.setAppearance(appearance);
    }
  }

  /** 選択して真ん中クリックで貼り付けるかを切り替える(main.tsx が写しから伝える)。OFF にしたら持っている選択を捨てる。 */
  setMiddleClickPaste(enabled: boolean): void {
    this.#middleClickPaste = enabled;
    if (!enabled) this.#selectionBuffer = "";
  }

  /**
   * ID のターミナルの真ん中クリック(ADR-020 の 1・2)。Arin が受けたら true(呼び出し側は既定の動作と xterm.js への伝達を止める)。
   * 持っている選択があれば、そのターミナルへフォーカスを移して貼る。設定が OFF・アプリがマウスを使っている
   * (Option を押していない)・持っていない ID なら false。
   */
  handleMiddleClick(id: TerminalId, altKey: boolean): boolean {
    const entry = this.#entries.get(id);
    if (entry === undefined || entry.disposed) return false;
    const { surface } = entry;
    const action = middleClickAction({ enabled: this.#middleClickPaste, appOwnsMouse: surface.appOwnsMouse(), altKey });
    if (action === "pass") return false;
    if (this.#selectionBuffer !== "") {
      surface.focus();
      surface.paste(this.#selectionBuffer);
    }
    return true;
  }

  /**
   * ID のターミナルの右クリックでメニューを出すか(ADR-020 の 2・3)。出すならその中身を決める様子、アプリに渡すなら null。
   * 右クリックの単語の選択(xterm.js)が済んでから呼ぶ。
   */
  terminalMenuFor(id: TerminalId, altKey: boolean): TerminalMenuContext | null {
    const entry = this.#entries.get(id);
    if (entry === undefined || entry.disposed) return null;
    if (!arinTakesMouse({ appOwnsMouse: entry.surface.appOwnsMouse(), altKey })) return null;
    return { selection: entry.surface.getSelection() };
  }

  /**
   * 右クリックのメニューの項目を実行する(ADR-020 の 3)。失敗は報告して投げない。
   * `context` はメニューを開いたときの様子(`terminalMenuFor`)。「コピー」はその選択を書き、無ければいまの選択を書く。
   */
  async runTerminalMenu(id: TerminalId, command: TerminalMenuCommand, context?: TerminalMenuContext): Promise<void> {
    const entry = this.#entries.get(id);
    if (entry === undefined || entry.disposed) return;
    const { surface } = entry;
    switch (command) {
      case "copy": {
        const text = context?.selection || surface.getSelection();
        if (text === "") return;
        try {
          await this.#backend.writeClipboardText(text);
        } catch (cause) {
          this.#reportError(`クリップボードに書けなかった: ${describeError(cause)}`);
        }
        return;
      }
      case "paste": {
        let text: string;
        try {
          text = await this.#backend.readClipboardText();
        } catch (cause) {
          this.#reportError(`クリップボードを読めなかった: ${describeError(cause)}`);
          return;
        }
        if (text === "" || entry.disposed) return;
        surface.focus();
        surface.paste(text);
        return;
      }
      case "select-all":
        surface.selectAll();
        return;
    }
  }

  /**
   * ID のターミナルの上で検索のキーを押したときに listener を呼ぶ(T61a。置き場所の部品が帯を開く)。やめる関数を返す。
   * サーフェスがまだ無くても登録できる。
   */
  onFindRequested(id: TerminalId, listener: () => void): () => void {
    return addListener(this.#findRequestListeners, id, listener);
  }

  /** ID のターミナルの検索の結果(今の位置と数)が変わったときに listener を呼ぶ。やめる関数を返す。 */
  onFindResults(id: TerminalId, listener: (results: FindResults) => void): () => void {
    return addListener(this.#findResultListeners, id, listener);
  }

  /** ID のターミナルで query の次の一致を探す。見つかれば true。持っていない ID・破棄の後は false。 */
  findNext(id: TerminalId, query: string, options: { readonly incremental?: boolean } = {}): boolean {
    const entry = this.#entries.get(id);
    if (entry === undefined || entry.disposed) return false;
    return entry.surface.findNext(query, options);
  }

  /** ID のターミナルで query の前の一致を探す。 */
  findPrevious(id: TerminalId, query: string): boolean {
    const entry = this.#entries.get(id);
    if (entry === undefined || entry.disposed) return false;
    return entry.surface.findPrevious(query);
  }

  /** ID のターミナルの検索の強調と選択を消す。 */
  clearFind(id: TerminalId): void {
    const entry = this.#entries.get(id);
    if (entry === undefined || entry.disposed) return;
    entry.surface.clearFind();
  }

  /** ID のサーフェスへ入力のフォーカスを移す。持っていない ID なら何もしない。 */
  focus(id: TerminalId): void {
    this.#entries.get(id)?.surface.focus();
  }

  /**
   * 写しにあるターミナルの状態を伝える(main.tsx が写しの更新ごとに呼ぶ)。
   * exited / failed のあいだは入力と寸法を送らず、送信待ちの入力も捨てる(終わったシェルへの書き込みは失敗し、
   * キーを押すたびに失敗を報告して報告の上限を使い切ってしまうため)。
   * failed は次の接続で起動をやり直せる(Rust の仕様)ので、connect を始めたら解く。サーフェスが無くても覚えておく。
   */
  setStatus(id: TerminalId, status: TerminalStatus): void {
    this.#statuses.set(id, status.kind);
    if (!this.#stopped(id)) return;
    const entry = this.#entries.get(id);
    entry?.input.clear();
    entry?.resize.clear();
  }

  /**
   * いまの行・桁で出力のチャネルをつなぐ。接続中・接続済みなら何もしない(同じ Promise を返す)。
   * 失敗は報告し、次に呼べば試し直す。この Promise は失敗しない。
   */
  connect(id: TerminalId): Promise<void> {
    const entry = this.#entry(id);
    if (entry.state === "connected") return Promise.resolve();
    if (entry.connecting !== null) return entry.connecting;

    if (!entry.visible) {
      // 隠したまま接続する: 表示中のターミナルの寸法で始める。まだ分からなければ分かるまで待たせる。
      if (this.#shown.size > 0 && this.#lastShownSize === null) {
        entry.wantsConnect = true;
        return Promise.resolve();
      }
      const shownSize = this.#lastShownSize;
      if (shownSize !== null && !sameSize(shownSize, entry.surface.size())) entry.surface.resize(shownSize);
    }
    entry.wantsConnect = false;
    const size = entry.surface.size();
    // 起動の失敗のあとの接続は、Rust がもう一度起動を試す。
    if (this.#statuses.get(id) === "failed") this.#statuses.delete(id);
    entry.state = "connecting";
    const subscription = this.#backend.connectTerminal(
      id,
      size.rows,
      size.cols,
      (data) => this.#onOutput(entry, data),
      (message) => {
        // Tauri 2.12.5 は生のバイト列を常に ArrayBuffer で渡すので、起きる経路は見つかっていない。
        // 取り込まなかった分の処理済みは返らない(回復は先送り。計画の M1 の見送り項目の割当)。
        if (entry.disposed) return;
        this.#reportError(`ターミナル ${id} の出力をバイト列にできなかったので捨てた(${typeof message})`);
      },
    );
    entry.subscription = subscription;
    entry.sentSize = size;
    if (entry.visible) {
      this.#noteShownSize(entry);
      this.#connectWaiting();
    }
    entry.connecting = subscription.connected.then(
      (outcome) => {
        entry.connecting = null;
        if (entry.disposed) return;
        entry.state = "connected";
        entry.input.setReady(true);
        const now = entry.surface.size();
        // 再接続で Rust が寸法を PTY に反映できなかったときは、変わっていなくても 1 回送り直す。
        if (!outcome.sizeApplied || entry.sentSize === null || !sameSize(entry.sentSize, now)) {
          this.#resize(entry, now);
        }
      },
      (cause: unknown) => {
        entry.connecting = null;
        entry.subscription = null;
        entry.sentSize = null;
        entry.input.clear();
        if (entry.disposed) return;
        entry.state = "idle";
        this.#reportError(`ターミナル ${id} に接続できなかった: ${describeError(cause)}`);
      },
    );
    return entry.connecting;
  }

  /**
   * 画面のコピー・ペーストのイベントを、フォーカスのあるターミナルへ振り分ける(設計書 §9.1、FR-043)。
   * - コピー: 選択があれば、その文字列を text/plain に書く
   * - ペースト: text/plain をそのターミナルに貼り付ける(PTY への入力になる)。文字列が無ければ貼り付けない
   * - 切り取り: ターミナルでは何もしない(false)
   *
   * 処理したら true を返す。呼び出し側はイベントの既定の動作と、xterm.js 自身の受け取りを止める。
   * false のとき(フォーカスがターミナルに無い、選択の無いコピー)は何もしていないので、既定の動作に任せる。
   */
  handleClipboard(kind: ClipboardKind, data: ClipboardText): boolean {
    const surface = this.#focusedSurface();
    const selection = surface?.getSelection() ?? "";
    const focus: ClipboardFocus =
      surface === undefined ? { kind: "other" } : { kind: "terminal", hasSelection: selection !== "" };
    switch (routeClipboard(kind, focus)) {
      case "copy-selection":
        data.setData(TEXT_FORMAT, selection);
        return true;
      case "paste": {
        const text = data.getData(TEXT_FORMAT);
        if (text !== "") surface?.paste(text);
        return true;
      }
      // ツリーの操作は、ツリーにフォーカスがあるときだけ。ここではフォーカス位置をターミナルかそれ以外でしか作らないので届かない
      // (ツリーへの振り分けは計画 T43c で入口の clipboardRouting に足す)
      case "tree-copy":
      case "tree-cut":
      case "tree-paste":
      case "none":
        return false;
    }
  }

  /**
   * メニューから届いた操作(menu-command イベント)を、フォーカスのあるターミナルへ振り分ける(設計書 §9.1)。
   * 「すべてを選択」はフォーカスのあるターミナルの全選択。処理したら true。フォーカスがターミナルに無ければ false
   * (何もしない)。
   */
  handleMenuCommand(command: MenuCommand): boolean {
    const surface = this.#focusedSurface();
    switch (routeMenuCommand(command, { kind: surface === undefined ? "other" : "terminal" })) {
      case "select-all-terminal":
        surface?.selectAll();
        return true;
      // 設定画面は main.tsx が uiStore で開く(ターミナルの操作ではない)。
      // エディタの全選択は main.tsx が EditorManager へ回す(ここには "terminal" か "other" しか渡さないので届かない)。
      case "select-all-editor":
      case "open-settings":
      case "none":
        return false;
    }
  }

  #focusedSurface(): TerminalSurface | undefined {
    for (const entry of this.#entries.values()) {
      if (entry.surface.hasFocus()) return entry.surface;
    }
    return undefined;
  }

  /**
   * ID のサーフェスを破棄し、出力の受け取りをやめ、対応を外す。持っていなければ何もせず false を返す。
   * サーフェスの dispose が例外を投げても、対応は先に外してあるので残らない(例外はそのまま伝える)。
   */
  dispose(id: TerminalId): boolean {
    const entry = this.#entries.get(id);
    if (!entry) return false;
    this.#entries.delete(id);
    entry.disposed = true;
    entry.input.close();
    entry.resize.close();
    entry.subscription?.close();
    entry.subscription = null;
    entry.slot?.removeChild(entry.surface.element);
    entry.slot = null;
    entry.surface.dispose();
    return true;
  }

  #entry(id: TerminalId, init: { visible: boolean } = { visible: true }): Entry {
    const existing = this.#entries.get(id);
    if (existing) return existing;
    const fontSize = this.#requestedFontSize ?? this.#appliedFontSize;
    const surface = this.#engine.createSurface(id, {
      ...(fontSize === null ? {} : { fontSize }),
      ...(this.#fontFamily === null ? {} : { fontFamily: this.#fontFamily }),
      appearance: this.#appearance,
    });
    if (!init.visible) surface.setVisible(false);
    const report = this.#reportError;
    const entry: Entry = {
      id,
      surface,
      state: "idle",
      subscription: null,
      connecting: null,
      // 接続の応答までは溜める(ready: false)。
      input: createSerialSender<InputBatch>({
        send: async (batch) => {
          for (const chunk of batch) {
            if (chunk.kind === "text") await this.#backend.writeTerminal(id, chunk.data);
            else await this.#backend.writeTerminalBytes(id, chunk.data);
          }
        },
        merge: inputBatchMerger(INPUT_QUEUE_LIMIT, () => {
          report(`ターミナル ${id} の送信待ちの入力が上限(${INPUT_QUEUE_LIMIT} 文字)を超えたので、超えた分を捨てた`);
        }),
        onError: (cause) => report(`ターミナル ${id} への入力を送れなかった: ${describeError(cause)}`),
        ready: false,
      }),
      resize: createSerialSender<TerminalSize>({
        send: (size) => this.#backend.resizeTerminal(id, size.rows, size.cols),
        merge: latest,
        onError: (cause) => report(`ターミナル ${id} の寸法を変えられなかった: ${describeError(cause)}`),
      }),
      sentSize: null,
      slot: null,
      visible: init.visible,
      wantsConnect: false,
      autoConnected: false,
      disposed: false,
    };
    const pushInput = (batch: InputBatch) => {
      if (entry.disposed || this.#stopped(id)) return;
      // 接続していない(接続の失敗のあとなど)ときの入力は送り先が無いので捨てる。
      if (entry.state !== "idle") entry.input.push(batch);
    };
    surface.onInput((data) => pushInput([{ kind: "text", data }]));
    surface.onBinary((data) => pushInput([{ kind: "bytes", data: binaryToBytes(data) }]));
    surface.onFindRequested(() => {
      if (entry.disposed) return;
      for (const listener of [...(this.#findRequestListeners.get(id) ?? [])]) listener();
    });
    surface.onFindResults((results) => {
      if (entry.disposed) return;
      for (const listener of [...(this.#findResultListeners.get(id) ?? [])]) listener(results);
    });
    surface.onOpenLink((url) => {
      if (!entry.disposed) this.#openLink?.(url);
    });
    surface.onSelectionChange(() => {
      if (entry.disposed || !this.#middleClickPaste) return;
      const text = surface.getSelection();
      // 選択を外しても、持っているものは残す(次に選ぶまで)。
      if (text !== "") this.#selectionBuffer = text;
    });
    surface.onResize((cols, rows) => {
      if (entry.disposed) return;
      this.#noteShownSize(entry);
      // 接続を待つあいだの変更は、接続のあとにまとめて送る。
      if (entry.state !== "connected") return;
      this.#resize(entry, { rows, cols });
    });
    this.#entries.set(id, entry);
    return entry;
  }

  #onOutput(entry: Entry, data: Uint8Array): void {
    if (entry.disposed) return;
    entry.surface.write(data).then(
      (processed) => {
        if (processed <= 0 || entry.disposed) return;
        this.#backend.ackTerminalOutput(entry.id, processed).catch((cause: unknown) => {
          this.#reportError(`ターミナル ${entry.id} の処理済みの量を返せなかった: ${describeError(cause)}`);
        });
      },
      (cause: unknown) => {
        this.#reportError(`ターミナル ${entry.id} に出力を書き込めなかった: ${describeError(cause)}`);
      },
    );
  }

  /**
   * 表示しているターミナル(置き場所に入っているもの)の寸法を、隠したまま作るサーフェスのために覚える。
   */
  #noteShownSize(entry: Entry): void {
    // 置き場所に入っていないサーフェスの寸法は、置き場所に合わせたものではないので使わない。
    if (!entry.visible || entry.disposed || entry.slot === null) return;
    this.#lastShownSize = entry.surface.size();
  }

  /** 表示中のターミナルの寸法が分かるまで待たせていた、隠したターミナルを接続する。 */
  #connectWaiting(): void {
    for (const waiting of [...this.#entries.values()]) {
      if (waiting.wantsConnect && !waiting.visible) void this.connect(waiting.id);
    }
  }

  /** シェルが終わっている(写しの状態が exited / failed)か。 */
  #stopped(id: TerminalId): boolean {
    const kind = this.#statuses.get(id);
    return kind === "exited" || kind === "failed";
  }

  #resize(entry: Entry, size: TerminalSize): void {
    if (this.#stopped(entry.id)) return;
    entry.sentSize = size;
    entry.resize.push(size);
  }
}
