// Rust との通信の型付きの包み(設計書 §4・§5.2)。
// 通信の実体(IpcTransport)は外から受け取る。本物は ./tauri.ts、テストでは src/test/fakeIpc.ts を渡す。

import type { AddProjectOutcome } from "./generated/AddProjectOutcome";
import type { AppSnapshot } from "./generated/AppSnapshot";
import type { CheckDocumentOutcome } from "./generated/CheckDocumentOutcome";
import type { CheckText } from "./generated/CheckText";
import type { CloseEditorOutcome } from "./generated/CloseEditorOutcome";
import type { CloseTabsOutcome } from "./generated/CloseTabsOutcome";
import type { ConflictResolution } from "./generated/ConflictResolution";
import type { ConnectOutcome } from "./generated/ConnectOutcome";
import type { DirListing } from "./generated/DirListing";
import type { DisplayMode } from "./generated/DisplayMode";
import type { EditorCloseRequest } from "./generated/EditorCloseRequest";
import type { EditorId } from "./generated/EditorId";
import type { ExternalDragEvent } from "./generated/ExternalDragEvent";
import type { FileOpOutcome } from "./generated/FileOpOutcome";
import type { FontSizeTarget } from "./generated/FontSizeTarget";
import type { MenuCommand } from "./generated/MenuCommand";
import type { NewEntryKind } from "./generated/NewEntryKind";
import type { OpenDocumentOutcome } from "./generated/OpenDocumentOutcome";
import type { OpenWithApp } from "./generated/OpenWithApp";
import type { PathKind } from "./generated/PathKind";
import type { ProjectColor } from "./generated/ProjectColor";
import type { ProjectId } from "./generated/ProjectId";
import type { QuitRequest } from "./generated/QuitRequest";
import type { RelPath } from "./generated/RelPath";
import type { RemoveProjectOutcome } from "./generated/RemoveProjectOutcome";
import type { SaveDocumentOutcome } from "./generated/SaveDocumentOutcome";
import type { SaveMode } from "./generated/SaveMode";
import type { ShortcutTable } from "./generated/ShortcutTable";
import type { TerminalColorScheme } from "./generated/TerminalColorScheme";
import type { TerminalId } from "./generated/TerminalId";
import type { ThemeMode } from "./generated/ThemeMode";
import type { UpdateNotice } from "./generated/UpdateNotice";
import type { TranslucencyTarget } from "./generated/TranslucencyTarget";
import type { TreeChange } from "./generated/TreeChange";

/**
 * 出力チャネルを Rust へ渡すときの値。中身は通信の実体が決める(Tauri では Channel のインスタンス)。
 * 画面のコードは中身を見ない。
 */
export type ChannelToken = { readonly __channelToken: unique symbol };

/**
 * 画面から呼べる Rust のコマンドと、その引数・戻り値の対応。
 * 名前は src-tauri/src/commands/ の関数名と合わせる。引数のキーは camelCase。戻り値の無いコマンドは null が返る。
 */
export interface CommandMap {
  get_app_snapshot: { args: undefined; result: AppSnapshot };
  /** ショートカットの表(T42e)。メニューバーと同じ表。行はコマンドの ID の順。 */
  get_shortcuts: { args: undefined; result: ShortcutTable };
  /** 設定の問題の知らせ(1 行。T65b)。問題が無ければ null。設定が変わると settings-changed が届くので呼び直す。 */
  get_settings_notice: { args: undefined; result: string | null };
  notify_app_ready: { args: undefined; result: null };
  report_frontend_error: { args: { message: string }; result: null };
  confirm_quit: { args: undefined; result: null };
  connect_terminal: {
    args: { terminalId: TerminalId; rows: number; cols: number; onOutput: ChannelToken };
    result: ConnectOutcome;
  };
  write_terminal: { args: { terminalId: TerminalId; data: string }; result: null };
  /** data は 0〜255 の数の配列(Rust の Vec<u8>)。 */
  write_terminal_bytes: { args: { terminalId: TerminalId; data: number[] }; result: null };
  new_terminal: { args: { projectId: ProjectId } | undefined; result: TerminalId };
  close_terminal: { args: { terminalId: TerminalId }; result: null };
  select_terminal: { args: { terminalId: TerminalId }; result: null };
  /** タブの並べ替え(ADR-019)。toIndex は同じプロジェクトの同じ種類のタブの並びで、動かしたあとの位置。 */
  move_terminal_tab: { args: { terminalId: TerminalId; toIndex: number }; result: null };
  /** タブ名を手で変える(T57d。FR-046)。前後の空白の除去・空なら自動の名前に戻す・制御文字と長さの検査は Rust。 */
  rename_terminal: { args: { terminalId: TerminalId; name: string }; result: null };
  move_editor_tab: { args: { editorId: EditorId; toIndex: number }; result: null };
  /**
   * タブをまとめて閉じる(タブの右クリックのメニュー。ADR-019)。dirtyEditorIds は画面が未保存と知っているエディタ。
   * 閉じるタブの動作中のターミナルと未保存のエディタのうち、確認済み(confirmed…。初めは空)に無いものがあれば、
   * 何も変えずに needsConfirmation と一覧を返す(確認した一覧を付けて呼び直す。増えていればもう一度確認を求める)。
   */
  close_tabs: { args: { projectId: ProjectId } & CloseTabsArgs; result: CloseTabsOutcome };
  ack_terminal_output: { args: { terminalId: TerminalId; bytes: number }; result: null };
  resize_terminal: { args: { terminalId: TerminalId; rows: number; cols: number }; result: null };
  add_project_by_dialog: { args: undefined; result: AddProjectOutcome };
  select_project: { args: { projectId: ProjectId }; result: null };
  remove_project: { args: { projectId: ProjectId; confirmed: boolean }; result: RemoveProjectOutcome };
  relink_project: { args: { projectId: ProjectId }; result: boolean };
  set_project_color: { args: { projectId: ProjectId; color: ProjectColor }; result: null };
  /** 表示名の変更(T58a。FR-005)。前後の空白の除去・空ならフォルダ名に戻す・制御文字と長さの検査は Rust。 */
  rename_project: { args: { projectId: ProjectId; name: string }; result: null };
  copy_project_path: { args: { projectId: ProjectId }; result: null };
  /** プロジェクトの並べ替え(カードのドラッグ。ADR-019)。toIndex は動かしたあとの位置。変わったら保存が予約される。 */
  move_project: { args: { projectId: ProjectId; toIndex: number }; result: null };
  set_pane_sizes: { args: { sidebarWidth: number; cardAreaHeight: number }; result: null };
  set_sidebar_collapsed: { args: { collapsed: boolean }; result: null };
  /** 右ペインの表示(T47b)。結果は写しの display で届く。状態が変わったときだけ写しが送られる。 */
  set_display_mode: { args: { mode: DisplayMode }; result: null };
  focus_terminal: { args: { terminalId: TerminalId }; result: null };
  /**
   * 文字の大きさ(M4.6。ADR-013 の 2)。delta だけ動かし、範囲の端で留める。変わったときだけ写しの fontSizes が届き、
   * 保存が予約される(state.json の ui)。settings.toml には触れない。
   */
  step_font_size: { args: { target: FontSizeTarget; delta: number }; result: null };
  /**
   * 透過(M4.7。ADR-014 の 1)。delta は % の差分(刻みの数ではない)。Rust が刻みの倍数に丸めて範囲の端で留める。
   * 変わったときだけ写しの translucency が届き、保存が予約される(state.json の ui)。
   */
  step_translucency: { args: { target: TranslucencyTarget; delta: number }; result: null };
  set_theme: { args: { theme: ThemeMode }; result: null };
  /** 文字の大きさ 2 つと透過 2 つを既定に戻す(ADR-014 の 1)。変わったときだけ写しが届く。 */
  reset_appearance: { args: undefined; result: null };
  /** 設定ファイルを開く(無いときだけ見本を作る。ADR-012 の 6)。パスは画面を通らない。 */
  open_settings_file: { args: undefined; result: null };
  /** 新しい版の確認の知らせ(ADR-018)。無ければ null。そのあとは update-changed で届く。 */
  get_update_notice: { args: undefined; result: UpdateNotice | null };
  dismiss_update_notice: { args: undefined; result: null };
  /** Releases のページをブラウザで開く(URL は Rust が持つ版から作る)。 */
  open_release_page: { args: undefined; result: null };
  /** 起動時に新しい版を確かめるか(写しの checkUpdates。オンにしたらその場で 1 回確かめる)。 */
  set_check_updates: { args: { enabled: boolean }; result: null };
  /** 選択して真ん中クリックで貼り付けるか(写しの middleClickPaste。ADR-020)。 */
  set_middle_click_paste: { args: { enabled: boolean }; result: null };
  /** ターミナルの配色(テーマに合わせる・いつもダーク。T56b)。結果は写しの terminalColorScheme・terminalAppearance で届く。 */
  set_terminal_color_scheme: { args: { scheme: TerminalColorScheme }; result: null };
  /**
   * ターミナルとエディタの本文のフォントの名前(T56a)。空なら既定。Rust が検査し、通らなければ理由の文で失敗する(何も変えない)。
   * 結果は写しの terminalFontFamily で届く。
   */
  set_terminal_font_family: { args: { family: string }; result: null };
  /**
   * アテンションで macOS 通知を出すか(写しの notifications。T57f、ADR-026)。ON にするときは Rust が通知の許可を求め、
   * 取れたときだけ ON にする。取れなければ理由の文で失敗する(OFF のまま)。
   */
  set_notifications: { args: { enabled: boolean }; result: null };
  /** 文字列をクリップボードに書く(ターミナルの右クリックの「コピー」。ADR-020)。空の文字列は書かない。 */
  write_clipboard_text: { args: { text: string }; result: null };
  /** クリップボードのプレーンテキスト(ターミナルの右クリックの「ペースト」)。無ければ空の文字列。 */
  read_clipboard_text: { args: undefined; result: string };
  /**
   * 本人が ⌘クリックしたターミナルの URL を既定のブラウザで開く(T61b。ADR-025)。開いてよいか(http・https だけ、
   * ホストがある、ユーザー名を含まない、見えない文字を含まない、長さの上限)は Rust が決め、拒んだら理由の文で失敗する。
   */
  open_url: { args: { url: string }; result: null };
  next_tile_page: { args: undefined; result: null };
  previous_tile_page: { args: undefined; result: null };
  /** terminalId を渡すと、そのタイルにフォーカスしてから拡大する(タイトルバーのダブルクリック)。閉じたタイルなら何もしない。 */
  toggle_tile_maximize: { args: { terminalId: TerminalId } | undefined; result: null };
  /** path はルート基準の相対パス(ルートは空の文字列)。絶対パス・`..` は Rust が拒否する。 */
  list_directory: { args: { projectId: ProjectId; path: RelPath }; result: DirListing };
  new_terminal_at: { args: { projectId: ProjectId; path: RelPath }; result: TerminalId };
  set_show_hidden: { args: { projectId: ProjectId; showHidden: boolean }; result: null };
  /** ツリーの展開中のフォルダの保存値(浅い順。T59a)。 */
  get_tree_expanded: { args: { projectId: ProjectId }; result: RelPath[] };
  /** ツリーの展開中のフォルダを保存する(T59a)。写しには載らない。 */
  set_tree_expanded: { args: { projectId: ProjectId; paths: RelPath[] }; result: null };
  /**
   * ファイル操作。項目はルート基準の相対パス(ルートは空の文字列)で指す。resolution は衝突したあとの呼び直しでだけ付ける
   * (省略=衝突なら何も変えずに conflict を返す)。
   */
  create_entry: {
    args: { projectId: ProjectId; parent: RelPath; name: string; kind: NewEntryKind; resolution?: ConflictResolution };
    result: FileOpOutcome;
  };
  rename_entry: {
    args: { projectId: ProjectId; path: RelPath; newName: string; resolution?: ConflictResolution };
    result: FileOpOutcome;
  };
  move_entry: {
    args: { projectId: ProjectId; source: RelPath; destDir: RelPath; resolution?: ConflictResolution };
    result: FileOpOutcome;
  };
  copy_entry: {
    args: { projectId: ProjectId; source: RelPath; destDir: RelPath; resolution?: ConflictResolution };
    result: FileOpOutcome;
  };
  trash_entry: { args: { projectId: ProjectId; path: RelPath }; result: FileOpOutcome };
  duplicate_entry: { args: { projectId: ProjectId; path: RelPath }; result: FileOpOutcome };
  copy_entries: { args: { projectId: ProjectId; paths: RelPath[] }; result: FileOpOutcome };
  cut_entries: { args: { projectId: ProjectId; paths: RelPath[] }; result: FileOpOutcome };
  paste_entries: {
    args: { projectId: ProjectId; destDir: RelPath; resolution?: ConflictResolution };
    result: FileOpOutcome;
  };
  /** 外から落とされた項目(番号 token で Rust が預かる)をフォルダへ写す(T60a。ADR-028)。必ずコピー。 */
  copy_external_drop: {
    args: { token: number; projectId: ProjectId; destDir: RelPath; resolution?: ConflictResolution };
    result: FileOpOutcome;
  };
  /** 外から落とされた項目を、ツリーの外に落としたものとして扱う(フォルダだけを登録する。FR-001)。 */
  register_external_drop: { args: { token: number }; result: null };
  /** 外から落とされた項目(番号 token)の預かりを捨てる(衝突の確認で中止した・使わないと決めた)。 */
  discard_external_drop: { args: { token: number }; result: null };
  /** デスクトップとパス(T42d)。項目はルート基準の相対パス(ルートは空の文字列)。絶対パスも挿入する文字列も送らない。 */
  reveal_entry: { args: { projectId: ProjectId; path: RelPath }; result: FileOpOutcome };
  open_entry: { args: { projectId: ProjectId; path: RelPath }; result: FileOpOutcome };
  /** 「このアプリケーションで開く」の候補(T59f)。表示名と Rust が振った番号だけ。アプリのパスは届かない。 */
  list_open_with_apps: { args: { projectId: ProjectId; path: RelPath }; result: OpenWithApp[] };
  /** 候補の番号 appId のアプリで開く(T59f)。Rust が開く直前に、その候補がいまの一覧にあるかを確かめ直す。 */
  open_entry_with: { args: { projectId: ProjectId; path: RelPath; appId: number }; result: FileOpOutcome };
  copy_entry_path: { args: { projectId: ProjectId; path: RelPath; kind: PathKind }; result: FileOpOutcome };
  /** 複数の項目のパスを改行区切りでコピー(T59d。FR-033)。 */
  copy_entry_paths: { args: { projectId: ProjectId; paths: RelPath[]; kind: PathKind }; result: FileOpOutcome };
  insert_entry_path: {
    args: { projectId: ProjectId; paths: RelPath[]; terminalId: TerminalId };
    result: FileOpOutcome;
  };
  /** プロジェクトのルートの絶対パスをターミナルへ(カードのドラッグ。ADR-023)。文字列は Rust が作る。 */
  insert_project_path: { args: { projectId: ProjectId; terminalId: TerminalId }; result: FileOpOutcome };
  /*
   * エディタ(M4.8。ADR-015 の 4)。引数はプロジェクトの ID・相対パス・エディタの ID だけ。絶対パスは送らず、届かない。
   */
  open_document: { args: { projectId: ProjectId; path: RelPath }; result: OpenDocumentOutcome };
  save_document: { args: { editorId: EditorId; text: string; mode: SaveMode }; result: SaveDocumentOutcome };
  check_document: { args: { editorId: EditorId; withText: CheckText }; result: CheckDocumentOutcome };
  adopt_document: { args: { editorId: EditorId; token: number }; result: boolean };
  set_document_dirty: { args: { editorId: EditorId; dirty: boolean }; result: null };
  select_editor: { args: { editorId: EditorId }; result: null };
  close_editor: { args: { editorId: EditorId; discard: boolean }; result: CloseEditorOutcome };
  set_editor_vim: { args: { enabled: boolean }; result: null };
}

export type CommandName = keyof CommandMap;

/**
 * Rust から届くイベントと、その中身の対応。名前は src-tauri/src/commands/app.rs(app-snapshot)と
 * src-tauri/src/events.rs(menu-command・quit-requested・tree-changed・settings-changed)の定数と合わせる。
 */
export interface EventMap {
  "app-snapshot": AppSnapshot;
  "menu-command": MenuCommand;
  "quit-requested": QuitRequest;
  "tree-changed": TreeChange;
  /** 設定が変わった(T65c)。中身は無い。表が変わったとき・知らせだけが変わったときのどちらでも届く。 */
  "settings-changed": null;
  /** ⌘W(メニュー)で表示中のエディタが未保存だった(M4.8。ADR-015 の 4)。Rust は閉じずにこれを送る。 */
  "editor-close-requested": EditorCloseRequest;
  /** 新しい版の確認の結果(ADR-018)。 */
  "update-changed": UpdateNotice | null;
  /** Finder などアプリの外からのドラッグ(T60a。ADR-028)。位置・件数・番号だけで、絶対パスは届かない。 */
  "external-drag": ExternalDragEvent;
}

export type EventName = keyof EventMap;

/** タブをまとめて閉じる求め(close_tabs の引数のうちプロジェクト以外。ADR-019)。 */
export interface CloseTabsArgs {
  terminalIds: TerminalId[];
  editorIds: EditorId[];
  /** 画面が未保存と知っているエディタ(Rust の未保存の印は遅れて届くことがある)。 */
  dirtyEditorIds: EditorId[];
  /** 本人が確認した動作中のターミナル。初めは空。 */
  confirmedTerminalIds: TerminalId[];
  /** 本人が確認した未保存のエディタ。初めは空。 */
  confirmedEditorIds: EditorId[];
}

/** 通信の実体。コマンド名と引数を Rust へ送り、戻り値を返す。 */
export type InvokeFn = <C extends CommandName>(
  command: C,
  args: CommandMap[C]["args"],
) => Promise<CommandMap[C]["result"]>;

/** 購読をやめる関数。 */
export type Unlisten = () => void;

/** Rust から生のバイト列を受け取るチャネル。 */
export interface OutputChannel {
  /** コマンドの引数に入れる値。 */
  readonly token: ChannelToken;
  /** 受け取りをやめる。2 回目以降は何もしない。 */
  close(): void;
}

/** 通信の実体(コマンド、チャネル、イベント)。 */
export interface IpcTransport {
  invoke: InvokeFn;
  /** チャネルを作る。Rust が送った 1 回ぶんの中身(Tauri では生のバイト列は ArrayBuffer)を onMessage に渡す。 */
  openChannel(onMessage: (message: unknown) => void): OutputChannel;
  /** イベントを購読する。購読が済んだら、やめる関数で解決する。 */
  listen<E extends EventName>(event: E, handler: (payload: EventMap[E]) => void): Promise<Unlisten>;
}

/** 接続中の出力の受け取り。 */
export interface OutputSubscription {
  /**
   * 接続のコマンドの結果。sizeApplied が false なら、再接続で寸法を PTY に反映できなかった(画面が寸法を送り直す)。
   * 失敗したら受け取りはやめてある。
   */
  readonly connected: Promise<ConnectOutcome>;
  /** 受け取りをやめる(以後に届いた出力は捨てる)。2 回目以降は何もしない。 */
  close(): void;
}

/** 画面が使う Rust の操作。 */
export interface ArinIpc {
  /** 状態の写しを取得する。 */
  getAppSnapshot(): Promise<AppSnapshot>;
  /**
   * ショートカットの表(コマンドの ID → キーと受け口)を取得する。起動時と、設定が変わったと届いたときに呼ぶ。
   * メニューバーのアクセラレータと同じ表(設定ファイルの値を当てたもの)。
   */
  getShortcuts(): Promise<ShortcutTable>;
  /** 設定の問題の知らせ(1 行)を取得する。問題が無ければ null。状態ファイルの知らせ(写しの notice)とは別。 */
  getSettingsNotice(): Promise<string | null>;
  /**
   * 設定が変わった(設定ファイルの保存を Rust が検知した)と届くたびに listener を呼ぶ。届いた時点で getShortcuts は
   * 新しい表を返す。購読が済んだら、やめる関数で解決する。
   */
  onSettingsChanged(listener: () => void): Promise<Unlisten>;
  /** 画面の準備ができたことを Rust へ知らせる。 */
  notifyAppReady(): Promise<void>;
  /** 状態の写しが変わるたびに listener を呼ぶ。購読が済んだら、やめる関数で解決する。 */
  onAppSnapshot(listener: (snapshot: AppSnapshot) => void): Promise<Unlisten>;
  /** 画面で起きた失敗を Rust へ知らせる(Rust が標準エラーに 1 行で書く)。 */
  reportFrontendError(message: string): Promise<void>;
  /**
   * メニューバーの項目から画面へ送られる操作(「すべてを選択」と「設定…」。⌘, もメニューの項目として届く)を受けるたびに
   * listener を呼ぶ。
   * タブの操作(⌘T・⌘W・⌘⇧[・⌘⇧])は Rust が行い、結果は写しで届く。購読が済んだら、やめる関数で解決する。
   */
  onMenuCommand(listener: (command: MenuCommand) => void): Promise<Unlisten>;
  /**
   * 終了の要求(⌘Q・ウィンドウの閉じるボタン)を Rust が動作中のターミナルのために止めたとき、動作中の一覧を渡して
   * listener を呼ぶ(FR-063)。確認したら confirmQuit を呼ぶ。取り消すなら何も呼ばない。購読が済んだら、やめる関数で解決する。
   */
  onQuitRequested(listener: (request: QuitRequest) => void): Promise<Unlisten>;
  /** 終了の確認で「終了」が選ばれた。Rust が状態を保存し、全ターミナルを終わらせてからアプリを終える。 */
  confirmQuit(): Promise<void>;
  /**
   * 出力のチャネルをつなぐ。最初の接続で Rust が rows × cols の PTY を起動する。
   * 届いた出力は 1 回ぶんずつ onOutput に渡す。バイト列にできない中身(toBytes が null)は onOutput に渡さず、
   * onUnreadable があればそこへ渡す(診断に報告するため)。
   */
  connectTerminal(
    id: TerminalId,
    rows: number,
    cols: number,
    onOutput: (data: Uint8Array) => void,
    onUnreadable?: (message: unknown) => void,
  ): OutputSubscription;
  /** キー入力・貼り付けの文字列を PTY に書き込む。 */
  writeTerminal(id: TerminalId, data: string): Promise<void>;
  /**
   * バイト列をそのまま PTY に書き込む(xterm.js の onBinary)。
   * 同じターミナルへの writeTerminal と合わせて、前の応答を待ってから次を送る(順序は送る側が保つ)。
   */
  writeTerminalBytes(id: TerminalId, data: Uint8Array): Promise<void>;
  /**
   * 新しいタブを開いて表示中にし、その ID を返す。シェルは接続で起動する。
   * プロジェクトを渡さなければ選択中のプロジェクトに開く。渡せば、そのプロジェクトを選んでから開く。
   */
  newTerminal(projectId?: ProjectId): Promise<TerminalId>;
  /**
   * ルートの中のフォルダ(相対パス。空の文字列はルート)を作業フォルダにして、新しいタブを開く(ツリーの「新規ターミナル」)。
   * そのプロジェクトを選び、開いたタブの ID を返す。フォルダが無い・ルートの外なら失敗する。
   */
  newTerminalAt(projectId: ProjectId, path: RelPath): Promise<TerminalId>;
  /** タブを閉じ、そのシェルを終わらせる。 */
  closeTerminal(id: TerminalId): Promise<void>;
  /** そのタブを表示中にする。 */
  selectTerminal(id: TerminalId): Promise<void>;
  /** ターミナルのタブを、同じプロジェクトのターミナルのタブの中で toIndex(動かしたあとの位置)へ動かす。 */
  moveTerminalTab(id: TerminalId, toIndex: number): Promise<void>;
  /**
   * タブ名を手で変える(T57d。FR-046)。入力をそのまま送る(前後の空白の除去・空なら自動の名前に戻すのは Rust)。
   * 制御文字・長すぎる名前は失敗(文言)。結果は写しの label・customLabel で届く。
   */
  renameTerminal(id: TerminalId, name: string): Promise<void>;
  /** エディタのタブを、同じプロジェクトのエディタのタブの中で toIndex(動かしたあとの位置)へ動かす。 */
  moveEditorTab(id: EditorId, toIndex: number): Promise<void>;
  /**
   * プロジェクトのタブのうち挙げたものをまとめて閉じる。動作中のターミナルか未保存のエディタのうち確認済みに無いものが
   * あれば、何も変えずに needsConfirmation と一覧を返す。
   */
  closeTabs(projectId: ProjectId, request: CloseTabsArgs): Promise<CloseTabsOutcome>;
  /** 出力を bytes バイト取り込んだことを知らせる(流量制御)。 */
  ackTerminalOutput(id: TerminalId, bytes: number): Promise<void>;
  /** 寸法(行・桁)を変える。 */
  resizeTerminal(id: TerminalId, rows: number, cols: number): Promise<void>;
  /**
   * Rust がフォルダ選択のダイアログを開き、選ばれたフォルダを登録して選び、タブを 1 枚開く。
   * 選んだパスは画面に届かない。登録済みのフォルダなら増やさずそれを選ぶ(alreadyRegistered)。取り消しは cancelled。
   */
  addProjectByDialog(): Promise<AddProjectOutcome>;
  /** プロジェクトを選ぶ。ターミナルには触れない。 */
  selectProject(id: ProjectId): Promise<void>;
  /**
   * プロジェクトを一覧から外す(フォルダは消さない)。動作中のターミナルがあり confirmed が false なら、
   * 何も変えずに needsConfirmation と一覧を返す(確認したら confirmed を true にして呼び直す)。
   */
  removeProject(id: ProjectId, confirmed: boolean): Promise<RemoveProjectOutcome>;
  /** Rust がフォルダ選択のダイアログを開き、選ばれたフォルダにつなぎ直す。つなぎ直したら true、取り消しは false。 */
  relinkProject(id: ProjectId): Promise<boolean>;
  /** プロジェクトの色を変える。 */
  setProjectColor(id: ProjectId, color: ProjectColor): Promise<void>;
  /** ルートの絶対パスを Rust がクリップボードに書く。選択は変えない。パスは画面に届かない。 */
  copyProjectPath(id: ProjectId): Promise<void>;
  /**
   * 表示名を変える(T58a。FR-005)。入力をそのまま送る(前後の空白の除去・空ならフォルダ名に戻すのは Rust)。
   * 制御文字・長すぎる名前は失敗(文言)。結果は写しの name で届く。
   */
  renameProject(id: ProjectId, name: string): Promise<void>;
  /** プロジェクトを toIndex(動かしたあとの位置)へ動かす。結果は写しの並びで届く。 */
  moveProject(id: ProjectId, toIndex: number): Promise<void>;
  /**
   * 左ペインの幅とカード領域の高さ(CSS ピクセル)を Rust へ送る。Rust が最小寸法などの規則で直し、写しで返す。
   * 変わったら保存が予約される(0.5 秒まとめ)。
   */
  setPaneSizes(sidebarWidth: number, cardAreaHeight: number): Promise<void>;
  /** 左ペインを折りたたむ・戻す。幅は Rust が覚えている。 */
  setSidebarCollapsed(collapsed: boolean): Promise<void>;
  /*
   * 右ペインの表示(FR-048・FR-052〜054)。グリッド・ページ・フォーカス・拡大の規則は Rust が持ち、結果は写しの display で届く。
   * 状態が変わらない呼び出し(同じモード、端のページ送り、タブ表示でのページ送りと拡大)では写しは送られない。
   */
  /** 表示モード(tabs / tiles)を変える。変わったら保存が予約される(ui.displayMode)。タブ表示にすると拡大は解ける。 */
  setDisplayMode(mode: DisplayMode): Promise<void>;
  /**
   * タイルにフォーカスする(タイルのクリック)。そのタブのプロジェクトが選ばれ、そのタブが表示中になる(ツリーも切り替わる)。
   * 知らない ID・持ち主の無いタブ(閉じたタイル)は何もしない(失敗にしない)。
   */
  focusTerminal(id: TerminalId): Promise<void>;
  /** 次のページへ送り、その先頭のタイルにフォーカスする。タブ表示・拡大中・最後のページでは何もしない。 */
  nextTilePage(): Promise<void>;
  /** 前のページへ送り、その先頭のタイルにフォーカスする。タブ表示・拡大中・最初のページでは何もしない。 */
  previousTilePage(): Promise<void>;
  /**
   * タイルを拡大する、または拡大を解く。タブ表示では何もしない。terminalId を渡すと、そのタイルにフォーカスしてから
   * 拡大する(1 回のコマンドで行うので、別のタイルを拡大しない)。渡さなければフォーカス中のタイル。
   */
  toggleTileMaximize(terminalId?: TerminalId): Promise<void>;
  /*
   * 文字の大きさ(M4.6。ADR-013 の 2)。結果は写しの fontSizes で届く(変わらない呼び出しでは届かない)。
   */
  /** target の文字の大きさを delta だけ動かす(範囲の端で留める)。 */
  stepFontSize(target: FontSizeTarget, delta: number): Promise<void>;
  /** target の透過を delta(% の差分)だけ動かす。結果は写しの translucency で届く(M4.7。ADR-014 の 1)。 */
  stepTranslucency(target: TranslucencyTarget, delta: number): Promise<void>;
  /** テーマの選び方(システム・ライト・ダーク)を替える。結果は写しの theme で届き、Rust がアプリの外観に当てる(ADR-016)。 */
  setTheme(theme: ThemeMode): Promise<void>;
  /** 文字の大きさ(ターミナル・画面)と透過(ウィンドウ・ターミナル)を既定に戻す。 */
  resetAppearance(): Promise<void>;
  /** 設定ファイル(settings.toml)を既定のアプリで開く。無いときだけ見本を作る。 */
  openSettingsFile(): Promise<void>;
  /** 新しい版の確認の知らせを取得する(ADR-018)。無ければ null。 */
  getUpdateNotice(): Promise<UpdateNotice | null>;
  /** 新しい版の確認の結果が届くたびに listener を呼ぶ。購読が済んだら、やめる関数で解決する。 */
  onUpdateChanged(listener: (notice: UpdateNotice | null) => void): Promise<Unlisten>;
  /** 新しい版の知らせを閉じる。 */
  dismissUpdateNotice(): Promise<void>;
  /** Releases のページをブラウザで開く。 */
  openReleasePage(): Promise<void>;
  /** 起動時に新しい版を確かめるかを切り替える。結果は写しの checkUpdates で届く。 */
  setCheckUpdates(enabled: boolean): Promise<void>;
  /** 選択して真ん中クリックで貼り付けるかを切り替える(ADR-020)。結果は写しの middleClickPaste で届く。 */
  setMiddleClickPaste(enabled: boolean): Promise<void>;
  /** ターミナルの配色を替える(T56b)。結果は写しの terminalColorScheme・terminalAppearance で届く。 */
  setTerminalColorScheme(scheme: TerminalColorScheme): Promise<void>;
  /** フォントの名前を替える(T56a)。検査を通らなければ理由の文で失敗する。 */
  setTerminalFontFamily(family: string): Promise<void>;
  /** アテンションの macOS 通知を切り替える(T57f)。ON で許可が取れなければ理由の文で失敗する。結果は写しの notifications で届く。 */
  setNotifications(enabled: boolean): Promise<void>;
  /** 文字列をクリップボードに書く(ターミナルの右クリックの「コピー」)。 */
  writeClipboardText(text: string): Promise<void>;
  /** クリップボードのプレーンテキストを読む(ターミナルの右クリックの「ペースト」)。無ければ空の文字列。 */
  readClipboardText(): Promise<string>;
  /** ターミナルの URL を既定のブラウザで開く(⌘クリック。T61b)。拒まれたら理由の文で失敗する。 */
  openUrl(url: string): Promise<void>;
  /**
   * フォルダの中身を問い合わせる(ツリーの展開)。path はルート基準の相対パスで、ルートは空の文字列。
   * Rust が除外(隠しファイル表示が OFF のとき)と並び順を当てて返す。プロジェクトやフォルダが見つからなければ notFound、
   * ファイルを指したら notADirectory、シンボリックリンクでルートの外へ出るなら outsideRoot(中身は読まない)。
   * 絶対パスは送らず、届かない。
   */
  listDirectory(projectId: ProjectId, path: RelPath): Promise<DirListing>;
  /** ツリーの隠しファイル表示を切り替える(プロジェクトごと)。結果は写しの showHidden で届き、保存が予約される。 */
  setShowHidden(projectId: ProjectId, showHidden: boolean): Promise<void>;
  /**
   * ツリーの展開中のフォルダの保存値(浅い順。FR-020、T59a)。起動後に初めてそのプロジェクトのツリーを出すときに読む。
   * 無くなったフォルダが含まれうる(開くときに黙って外す)。
   */
  getTreeExpanded(projectId: ProjectId): Promise<RelPath[]>;
  /** ツリーの展開中のフォルダを保存する(FR-020、T59a)。Rust が重なりを除き、浅い順に並べて上限の件数までにする。 */
  setTreeExpanded(projectId: ProjectId, paths: readonly RelPath[]): Promise<void>;
  /**
   * 選択中のプロジェクトのツリーで外からの変更が届くたびに listener を呼ぶ(Rust は選択中のプロジェクトのルートだけを監視する)。
   * 中身はプロジェクト ID と、中身が変わったフォルダの相対パス(ルートは空の文字列)、全部読み直しの印。絶対パスは届かない。
   * 除外(隠しファイル表示が OFF のとき)の中の変更は届かない。購読が済んだら、やめる関数で解決する。
   */
  onTreeChanged(listener: (change: TreeChange) => void): Promise<Unlisten>;
  /*
   * ファイル操作(FR-025〜030)。どれもプロジェクトの ID とルート基準の相対パスで指し、応答は FileOpOutcome で返る:
   * done(select は操作のあとに選ぶ項目。無ければ null)・notFound(実行の時点で無かった。何も変えていない)・
   * conflict(置く先に同じ名前がある。何も変えていない。確認を出し、resolution を付けて呼び直す。中止なら呼び直さない)・
   * invalidName・notAllowed(ルート自体・ルートの外・自分の子孫へ)・failed(1 行の文言)。
   * ツリーの更新は tree-changed と画面の読み直しに任せる。絶対パスは送らず、届かない。
   */
  /** フォルダ parent(ルートは空の文字列)に空のファイルかフォルダ name を作る。 */
  createEntry(
    projectId: ProjectId,
    parent: RelPath,
    name: string,
    kind: NewEntryKind,
    resolution?: ConflictResolution,
  ): Promise<FileOpOutcome>;
  /** 項目 path の名前を newName に変える。 */
  renameEntry(
    projectId: ProjectId,
    path: RelPath,
    newName: string,
    resolution?: ConflictResolution,
  ): Promise<FileOpOutcome>;
  /** 項目 source をフォルダ destDir の中へ移す(ツリー内のドロップ)。 */
  moveEntry(
    projectId: ProjectId,
    source: RelPath,
    destDir: RelPath,
    resolution?: ConflictResolution,
  ): Promise<FileOpOutcome>;
  /** 項目 source をフォルダ destDir の中へ写す(⌥ を押しながらのドロップ)。 */
  copyEntry(
    projectId: ProjectId,
    source: RelPath,
    destDir: RelPath,
    resolution?: ConflictResolution,
  ): Promise<FileOpOutcome>;
  /** 項目 path をゴミ箱に入れる(ゴミ箱を経由しない削除は無い)。 */
  trashEntry(projectId: ProjectId, path: RelPath): Promise<FileOpOutcome>;
  /** 項目 path を同じフォルダに複製する(`a のコピー.ts`・`a のコピー 2.ts`。既存は上書きしない。FR-034)。 */
  duplicateEntry(projectId: ProjectId, path: RelPath): Promise<FileOpOutcome>;
  /** 項目 paths をファイルの URL としてペーストボードに書く(Finder にペーストできる)。 */
  copyEntries(projectId: ProjectId, paths: RelPath[]): Promise<FileOpOutcome>;
  /** 項目 paths を切り取る(ファイルはペーストまで動かない)。 */
  cutEntries(projectId: ProjectId, paths: RelPath[]): Promise<FileOpOutcome>;
  /**
   * ペーストボードのファイルをフォルダ destDir の中へ置く。切り取ったものなら移し、ほか(Finder でコピーしたものなど)はコピーする。
   * ペーストボードにファイルが無ければ何もせず done(select は null)。
   */
  pasteEntries(projectId: ProjectId, destDir: RelPath, resolution?: ConflictResolution): Promise<FileOpOutcome>;
  /**
   * Finder などアプリの外からのドラッグが届くたびに listener を呼ぶ(T60a。ADR-028)。落とされたパスは Rust が預かり、
   * ここには位置・件数・番号だけが届く。購読が済んだら、やめる関数で解決する。
   */
  onExternalDrag(listener: (event: ExternalDragEvent) => void): Promise<Unlisten>;
  /** 外から落とされた項目(番号 token)をフォルダ destDir の中へ写す。必ずコピー。衝突は pasteEntries と同じ。 */
  copyExternalDrop(
    token: number,
    projectId: ProjectId,
    destDir: RelPath,
    resolution?: ConflictResolution,
  ): Promise<FileOpOutcome>;
  /** 外から落とされた項目(番号 token)をツリーの外に落としたものとして扱う(フォルダだけを登録する)。 */
  registerExternalDrop(token: number): Promise<void>;
  /** 外から落とされた項目(番号 token)の預かりを Rust に捨てさせる(衝突の確認で中止した・使わないと決めた)。 */
  discardExternalDrop(token: number): Promise<void>;
  /*
   * デスクトップとパス(FR-015・FR-016・FR-018・FR-024)。応答は FileOpOutcome(done の select は常に null)。
   * notFound=項目が無い、notAllowed=ルートの外(リンク経由を含む)・ルート自体、failed=1 行の文言。絶対パスは届かない。
   */
  /** 項目 path を Finder で選んだ状態で表示する。ルート(空の文字列)も表示できる。 */
  revealEntry(projectId: ProjectId, path: RelPath): Promise<FileOpOutcome>;
  /**
   * ファイル path を開けるアプリの候補(T59f。表示名と番号だけ)。開けないファイル(フォルダ・リンク・実行できるもの)は空。
   */
  listOpenWithApps(projectId: ProjectId, path: RelPath): Promise<OpenWithApp[]>;
  /** ファイル path を候補の番号 appId のアプリで開く(T59f)。 */
  openEntryWith(projectId: ProjectId, path: RelPath, appId: number): Promise<FileOpOutcome>;
  /**
   * ファイル path を既定のアプリで開く。フォルダ(画面が開閉する)・リンク・実行できるファイル・ルートは開かず
   * failed か notAllowed を返す。
   */
  openEntry(projectId: ProjectId, path: RelPath): Promise<FileOpOutcome>;
  /**
   * 項目 path のパスを Rust がクリップボードに書く(kind が relative なら相対、absolute なら絶対)。パスは画面に届かない。
   * ルートの絶対パスは path を空の文字列にして呼ぶ(ルートの相対パスは notAllowed)。
   */
  copyEntryPath(projectId: ProjectId, path: RelPath, kind: PathKind): Promise<FileOpOutcome>;
  /**
   * 項目 paths のパスを、渡した順に改行(`\n`)でつないで Rust がクリップボードに書く(T59d。FR-033。末尾に改行は付けない)。
   * パスは画面に届かない。どれか 1 つでも範囲の外・見つからないなら何も書かない。
   */
  copyEntryPaths(projectId: ProjectId, paths: RelPath[], kind: PathKind): Promise<FileOpOutcome>;
  /**
   * 項目 paths のパスを、Rust がエスケープして末尾に空白を 1 つ付け、ターミナル terminalId の入力行に書く。Enter は送らない。
   * 宛先が同じプロジェクトのターミナルなら相対パス、違えば絶対パス。宛先が無い・動いていなければ何も書かず failed。
   * M3 の宛先は、選択中のプロジェクトの表示中のタブ(パスをターミナルに挿入)か、ドロップ先のターミナル。
   */
  insertEntryPath(projectId: ProjectId, paths: RelPath[], terminalId: TerminalId): Promise<FileOpOutcome>;
  /**
   * プロジェクトのルートの絶対パスを、Rust がエスケープして末尾に空白を 1 つ付け、ターミナル terminalId の入力行に書く
   * (カードをターミナルへドラッグ。ADR-023)。Enter は送らない。同じプロジェクトのターミナルでも絶対パス。
   */
  insertProjectPath(projectId: ProjectId, terminalId: TerminalId): Promise<FileOpOutcome>;
  /*
   * エディタ(M4.8。ADR-015 の 4・5)。タブの並び・表示中・未保存の印は写しの editors とカードの editorIds・shownEditorId で届く。
   * 文書の中身は写しに載せず、コマンドの応答で受け取る。
   */
  /** `.md`・`.markdown` を開いて表示する(タイル表示ならタブ表示に替わる)。開いていれば表示だけ(already-open)。 */
  openDocument(projectId: ProjectId, path: RelPath): Promise<OpenDocumentOutcome>;
  /**
   * 保存する(本人の保存の操作のときだけ)。mode が normal なら外で変わっていれば書かず、overwrite は版を比べずに置き換え
   * (無ければ作らない)、create は無いときだけ作る(同じ名前があれば changed-outside)。保存できたら Rust は版を持ち直すが、
   * 未保存の印は替えない(画面が送る)。
   */
  saveDocument(editorId: EditorId, text: string, mode: SaveMode): Promise<SaveDocumentOutcome>;
  /**
   * 外で変わったかを調べる。Rust の状態は変えない。withText が if-changed(変わっていれば)・always(変わっていなくても)なら
   * 本文と読んだ版の印(token)を返す。本文を当てたら adoptDocument でその印を送る。
   */
  checkDocument(editorId: EditorId, withText: CheckText): Promise<CheckDocumentOutcome>;
  /** checkDocument の本文を当てた。印が Rust の保留中の版と合えば、Rust が版を持ち直して true。 */
  adoptDocument(editorId: EditorId, token: number): Promise<boolean>;
  /** 未保存の有無を知らせる(変わり目だけ送る)。 */
  setDocumentDirty(editorId: EditorId, dirty: boolean): Promise<void>;
  /** そのエディタのタブを表示する。 */
  selectEditor(editorId: EditorId): Promise<void>;
  /** エディタのタブを閉じる。未保存で discard が偽なら閉じずに needs-confirmation。 */
  closeEditor(editorId: EditorId, discard: boolean): Promise<CloseEditorOutcome>;
  /** Vim のキー操作を切り替える(写しの editor.vim で届き、state.json の ui.editorVim に残る)。 */
  setEditorVim(enabled: boolean): Promise<void>;
  /** ⌘W で表示中のエディタが未保存だったと届くたびに listener を呼ぶ。購読が済んだら、やめる関数で解決する。 */
  onEditorCloseRequested(listener: (request: EditorCloseRequest) => void): Promise<Unlisten>;
}

/**
 * チャネルで届いた 1 回ぶんの中身をバイト列にする。
 * Tauri は生のバイト列を ArrayBuffer で渡す。念のため型付き配列と数の配列も受ける。それ以外は null。
 */
export function toBytes(message: unknown): Uint8Array | null {
  if (message instanceof ArrayBuffer) return new Uint8Array(message);
  if (ArrayBuffer.isView(message)) {
    return new Uint8Array(message.buffer, message.byteOffset, message.byteLength);
  }
  if (Array.isArray(message) && message.every((b) => Number.isInteger(b) && b >= 0 && b <= 255)) {
    return Uint8Array.from(message as number[]);
  }
  return null;
}

/** 衝突の対処は、あるときだけ引数に載せる(無いときはキーごと省く)。 */
function withResolution<A extends object>(
  args: A,
  resolution: ConflictResolution | undefined,
): A & { resolution?: ConflictResolution } {
  return resolution === undefined ? args : { ...args, resolution };
}

export function createIpc(transport: IpcTransport): ArinIpc {
  const { invoke } = transport;
  const done = async (result: Promise<null>): Promise<void> => {
    await result;
  };
  return {
    getAppSnapshot: () => invoke("get_app_snapshot", undefined),
    getShortcuts: () => invoke("get_shortcuts", undefined),
    getSettingsNotice: () => invoke("get_settings_notice", undefined),
    onSettingsChanged: (listener) => transport.listen("settings-changed", () => listener()),
    notifyAppReady: () => done(invoke("notify_app_ready", undefined)),
    onAppSnapshot: (listener) => transport.listen("app-snapshot", listener),
    reportFrontendError: (message) => done(invoke("report_frontend_error", { message })),
    onMenuCommand: (listener) => transport.listen("menu-command", listener),
    onQuitRequested: (listener) => transport.listen("quit-requested", listener),
    confirmQuit: () => done(invoke("confirm_quit", undefined)),
    connectTerminal: (terminalId, rows, cols, onOutput, onUnreadable) => {
      let closed = false;
      const channel = transport.openChannel((message) => {
        if (closed) return;
        const bytes = toBytes(message);
        if (bytes !== null) onOutput(bytes);
        else onUnreadable?.(message);
      });
      const close = () => {
        if (closed) return;
        closed = true;
        channel.close();
      };
      const connected = invoke("connect_terminal", {
        terminalId,
        rows,
        cols,
        onOutput: channel.token,
      }).then(
        (outcome) => outcome,
        (cause: unknown) => {
          close();
          throw cause;
        },
      );
      return { connected, close };
    },
    writeTerminal: (terminalId, data) => done(invoke("write_terminal", { terminalId, data })),
    writeTerminalBytes: (terminalId, data) =>
      done(invoke("write_terminal_bytes", { terminalId, data: Array.from(data) })),
    newTerminal: (projectId) => invoke("new_terminal", projectId === undefined ? undefined : { projectId }),
    closeTerminal: (terminalId) => done(invoke("close_terminal", { terminalId })),
    selectTerminal: (terminalId) => done(invoke("select_terminal", { terminalId })),
    moveTerminalTab: (terminalId, toIndex) => done(invoke("move_terminal_tab", { terminalId, toIndex })),
    renameTerminal: (terminalId, name) => done(invoke("rename_terminal", { terminalId, name })),
    moveEditorTab: (editorId, toIndex) => done(invoke("move_editor_tab", { editorId, toIndex })),
    closeTabs: (projectId, request) => invoke("close_tabs", { projectId, ...request }),
    ackTerminalOutput: (terminalId, bytes) =>
      done(invoke("ack_terminal_output", { terminalId, bytes })),
    resizeTerminal: (terminalId, rows, cols) =>
      done(invoke("resize_terminal", { terminalId, rows, cols })),
    addProjectByDialog: () => invoke("add_project_by_dialog", undefined),
    selectProject: (projectId) => done(invoke("select_project", { projectId })),
    removeProject: (projectId, confirmed) => invoke("remove_project", { projectId, confirmed }),
    relinkProject: (projectId) => invoke("relink_project", { projectId }),
    setProjectColor: (projectId, color) => done(invoke("set_project_color", { projectId, color })),
    copyProjectPath: (projectId) => done(invoke("copy_project_path", { projectId })),
    renameProject: (projectId, name) => done(invoke("rename_project", { projectId, name })),
    moveProject: (projectId, toIndex) => done(invoke("move_project", { projectId, toIndex })),
    setPaneSizes: (sidebarWidth, cardAreaHeight) =>
      done(invoke("set_pane_sizes", { sidebarWidth, cardAreaHeight })),
    setSidebarCollapsed: (collapsed) => done(invoke("set_sidebar_collapsed", { collapsed })),
    setDisplayMode: (mode) => done(invoke("set_display_mode", { mode })),
    focusTerminal: (terminalId) => done(invoke("focus_terminal", { terminalId })),
    nextTilePage: () => done(invoke("next_tile_page", undefined)),
    previousTilePage: () => done(invoke("previous_tile_page", undefined)),
    toggleTileMaximize: (terminalId) =>
      done(invoke("toggle_tile_maximize", terminalId === undefined ? undefined : { terminalId })),
    stepFontSize: (target, delta) => done(invoke("step_font_size", { target, delta })),
    stepTranslucency: (target, delta) => done(invoke("step_translucency", { target, delta })),
    setTheme: (theme) => done(invoke("set_theme", { theme })),
    resetAppearance: () => done(invoke("reset_appearance", undefined)),
    openSettingsFile: () => done(invoke("open_settings_file", undefined)),
    getUpdateNotice: () => invoke("get_update_notice", undefined),
    onUpdateChanged: (listener) => transport.listen("update-changed", listener),
    dismissUpdateNotice: () => done(invoke("dismiss_update_notice", undefined)),
    openReleasePage: () => done(invoke("open_release_page", undefined)),
    setCheckUpdates: (enabled) => done(invoke("set_check_updates", { enabled })),
    setMiddleClickPaste: (enabled) => done(invoke("set_middle_click_paste", { enabled })),
    setTerminalColorScheme: (scheme) => done(invoke("set_terminal_color_scheme", { scheme })),
    setTerminalFontFamily: (family) => done(invoke("set_terminal_font_family", { family })),
    setNotifications: (enabled) => done(invoke("set_notifications", { enabled })),
    writeClipboardText: (text) => done(invoke("write_clipboard_text", { text })),
    readClipboardText: () => invoke("read_clipboard_text", undefined),
    openUrl: (url) => done(invoke("open_url", { url })),
    listDirectory: (projectId, path) => invoke("list_directory", { projectId, path }),
    newTerminalAt: (projectId, path) => invoke("new_terminal_at", { projectId, path }),
    setShowHidden: (projectId, showHidden) => done(invoke("set_show_hidden", { projectId, showHidden })),
    getTreeExpanded: (projectId) => invoke("get_tree_expanded", { projectId }),
    setTreeExpanded: (projectId, paths) => done(invoke("set_tree_expanded", { projectId, paths: [...paths] })),
    onTreeChanged: (listener) => transport.listen("tree-changed", listener),
    createEntry: (projectId, parent, name, kind, resolution) =>
      invoke("create_entry", withResolution({ projectId, parent, name, kind }, resolution)),
    renameEntry: (projectId, path, newName, resolution) =>
      invoke("rename_entry", withResolution({ projectId, path, newName }, resolution)),
    moveEntry: (projectId, source, destDir, resolution) =>
      invoke("move_entry", withResolution({ projectId, source, destDir }, resolution)),
    copyEntry: (projectId, source, destDir, resolution) =>
      invoke("copy_entry", withResolution({ projectId, source, destDir }, resolution)),
    trashEntry: (projectId, path) => invoke("trash_entry", { projectId, path }),
    duplicateEntry: (projectId, path) => invoke("duplicate_entry", { projectId, path }),
    copyEntries: (projectId, paths) => invoke("copy_entries", { projectId, paths }),
    cutEntries: (projectId, paths) => invoke("cut_entries", { projectId, paths }),
    pasteEntries: (projectId, destDir, resolution) =>
      invoke("paste_entries", withResolution({ projectId, destDir }, resolution)),
    onExternalDrag: (listener) => transport.listen("external-drag", listener),
    copyExternalDrop: (token, projectId, destDir, resolution) =>
      invoke("copy_external_drop", withResolution({ token, projectId, destDir }, resolution)),
    registerExternalDrop: (token) => done(invoke("register_external_drop", { token })),
    discardExternalDrop: (token) => done(invoke("discard_external_drop", { token })),
    revealEntry: (projectId, path) => invoke("reveal_entry", { projectId, path }),
    openEntry: (projectId, path) => invoke("open_entry", { projectId, path }),
    listOpenWithApps: (projectId, path) => invoke("list_open_with_apps", { projectId, path }),
    openEntryWith: (projectId, path, appId) => invoke("open_entry_with", { projectId, path, appId }),
    copyEntryPath: (projectId, path, kind) => invoke("copy_entry_path", { projectId, path, kind }),
    copyEntryPaths: (projectId, paths, kind) => invoke("copy_entry_paths", { projectId, paths, kind }),
    insertEntryPath: (projectId, paths, terminalId) =>
      invoke("insert_entry_path", { projectId, paths, terminalId }),
    insertProjectPath: (projectId, terminalId) => invoke("insert_project_path", { projectId, terminalId }),
    openDocument: (projectId, path) => invoke("open_document", { projectId, path }),
    saveDocument: (editorId, text, mode) => invoke("save_document", { editorId, text, mode }),
    checkDocument: (editorId, withText) => invoke("check_document", { editorId, withText }),
    adoptDocument: (editorId, token) => invoke("adopt_document", { editorId, token }),
    setDocumentDirty: (editorId, dirty) => done(invoke("set_document_dirty", { editorId, dirty })),
    selectEditor: (editorId) => done(invoke("select_editor", { editorId })),
    closeEditor: (editorId, discard) => invoke("close_editor", { editorId, discard }),
    setEditorVim: (enabled) => done(invoke("set_editor_vim", { enabled })),
    onEditorCloseRequested: (listener) => transport.listen("editor-close-requested", listener),
  };
}
