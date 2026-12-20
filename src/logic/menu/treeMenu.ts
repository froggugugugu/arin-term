// ツリーの右クリックのメニュー(FR-024、FR-025、FR-035、PRD §6.4、設計書 §9.1)。DOM を使わない純粋な関数。
//
// 画面(src/ui/menu)は、ここで組み立てた項目をそのまま映し、選ばれた項目の `command` を操作に渡す。
// M3 に出すのは PRD §6.4 の Must の項目だけ(計画【仮定】7)。キーの表示はショートカットの表から引く(前提 (e))。
// ショートカットで同じ操作をするときも `treeShortcutCommand` でここの項目から引き、有効・無効をメニューとそろえる。
//
// パスはルート基準の相対パス(区切りは `/`、空の文字列はルート)。src/logic は生成した型を import しないので、文字列で持つ。

import { isMarkdownPath } from "../editor/documentPath";
import { type ShortcutCommandId, type ShortcutTable, shortcutLabel } from "../keys/shortcutTable";

/**
 * メニューを開いた場所。
 * - `file`: ファイルの行(【仮定】リンクの行もここ。フォルダへのリンクは展開しないので、中に作らない)
 * - `folder`: フォルダの行
 * - `root`: ルート(ツリーのヘッダ。計画【仮定】1)
 * - `blank`: 余白(=ルート)
 */
export type TreeMenuTarget =
  | { readonly kind: "file"; readonly path: string }
  | { readonly kind: "folder"; readonly path: string }
  | { readonly kind: "root" }
  | { readonly kind: "blank" };

/** メニューを組み立てるのに要る、画面の値。 */
export interface TreeMenuContext {
  /** 選択中のプロジェクトに表示中のタブがあるか(無ければ「パスをターミナルに挿入」は無効。計画【仮定】16)。 */
  readonly hasTab: boolean;
  /** 隠しファイルを表示しているか(余白の「隠しファイルを表示」の印)。 */
  readonly showHidden: boolean;
  /** ショートカットの表(項目のキーの表示に使う)。 */
  readonly shortcuts: ShortcutTable;
  /**
   * 複数の項目を選んでいて、その中の行で開いたか。真なら、1 つの項目が相手の操作(開く・Finder で表示・パスの挿入・
   * 名称変更・ゴミ箱)を無効にする。切り取り・コピーとパスのコピー(改行区切り。T59d)は `selectedPaths` の全部を相手にする。
   */
  readonly multiple?: boolean;
  /**
   * 複数の選択のときの、切り取り・コピー・パスのコピーの相手(選んだフォルダの中の項目は外し、見えている順。dragSources と同じ)。
   * `multiple` が真のときだけ見る。
   */
  readonly selectedPaths?: readonly string[];
  /**
   * 「このアプリケーションで開く」の候補(T59f。Rust がそのファイルを開けるアプリを OS に問い合わせた結果)。
   * 渡さない・`loading` のあいだは「読み込み中…」の無効の 1 行。`apps` が空なら「候補がありません」の無効の 1 行。
   */
  readonly openWith?: OpenWithMenuState;
}

/** 「このアプリケーションで開く」の候補 1 つ(Rust の OpenWithApp と同じ形。アプリのパスは持たない)。 */
export interface OpenWithMenuApp {
  readonly id: number;
  readonly name: string;
  readonly isDefault: boolean;
}

/** 「このアプリケーションで開く」の候補の読み込みの状態。 */
export type OpenWithMenuState =
  | { readonly state: "loading" }
  | { readonly state: "ready"; readonly apps: readonly OpenWithMenuApp[] };

/** 選ばれたときの操作。`path`・`parent`・`destination` はルート基準の相対パス(空の文字列はルート)。 */
export type TreeMenuCommand =
  | { readonly type: "open"; readonly path: string }
  /** 既定のアプリで開く(M4.8。`.md`・`.markdown` は「開く」がエディタになるので、今までの開き方をここに残す)。 */
  | { readonly type: "open-external"; readonly path: string }
  /** 選んだアプリで開く(T59f。FR-034)。`appId` は Rust が振った候補の番号(アプリのパスは送らない)。 */
  | { readonly type: "open-with"; readonly path: string; readonly appId: number }
  /** 何もしない(「このアプリケーションで開く」の「読み込み中…」「候補がありません」の行)。 */
  | { readonly type: "none" }
  | { readonly type: "reveal"; readonly path: string }
  | { readonly type: "insert-path"; readonly path: string }
  /** そのフォルダを作業フォルダにして新しいターミナルを開く。`folder` は置き場所と同じ決め方(creationParent)。 */
  | { readonly type: "new-terminal"; readonly folder: string }
  | { readonly type: "copy-path"; readonly path: string; readonly style: "relative" | "absolute" }
  /** 複数の項目のパスを、見えている順に改行区切りでコピー(T59d。FR-033)。 */
  | { readonly type: "copy-paths"; readonly paths: readonly string[]; readonly style: "relative" | "absolute" }
  | { readonly type: "cut"; readonly paths: readonly string[] }
  | { readonly type: "copy"; readonly paths: readonly string[] }
  | { readonly type: "paste"; readonly destination: string }
  | { readonly type: "rename"; readonly path: string }
  | { readonly type: "trash"; readonly path: string }
  /** 同じフォルダに複製する(`a のコピー.ts`。T59e。FR-034)。 */
  | { readonly type: "duplicate"; readonly path: string }
  | { readonly type: "new-file"; readonly parent: string }
  | { readonly type: "new-folder"; readonly parent: string }
  | { readonly type: "toggle-hidden" }
  | { readonly type: "collapse-all" };

/** メニューの 1 項目。`shortcut` は表のキーの表示(無ければ null)。`checked` は切替の項目だけが持つ。 */
export interface TreeMenuItem {
  readonly kind: "command";
  readonly label: string;
  readonly command: TreeMenuCommand;
  readonly enabled: boolean;
  /** 同じ操作のショートカットのコマンドの ID(無ければ null)。 */
  readonly shortcutId: ShortcutCommandId | null;
  readonly shortcut: string | null;
  readonly checked?: boolean;
}

/** 下の階層の 1 項目(「このアプリケーションで開く」の候補)。キーは持たない。 */
export interface TreeMenuChoice {
  readonly label: string;
  readonly command: TreeMenuCommand;
  readonly enabled: boolean;
}

/** 下の階層を持つ項目(「このアプリケーションで開く」。T59f)。 */
export interface TreeMenuSubmenu {
  readonly kind: "submenu";
  readonly label: string;
  readonly enabled: boolean;
  readonly items: readonly TreeMenuChoice[];
}

/** メニューの 1 行。 */
export type TreeMenuEntry = TreeMenuItem | TreeMenuSubmenu | { readonly kind: "separator" };

/** 「このアプリケーションで開く」の項目の名前。 */
export const OPEN_WITH_LABEL = "このアプリケーションで開く";

/**
 * 「このアプリケーションで開く」の下の階層を作る。ファイル 1 つのときだけ有効(フォルダ・ルート・複数の選択では無効。
 * 「開く」がふつうのファイルだけを開くのに合わせる)。候補は既定のアプリに「（既定）」を付ける。キーは付けない。
 */
function openWithSubmenu(target: TreeMenuTarget, one: boolean, state: OpenWithMenuState | undefined): TreeMenuSubmenu {
  const enabled = target.kind === "file" && one;
  const none = (label: string): TreeMenuChoice => ({ label, command: { type: "none" }, enabled: false });
  let items: TreeMenuChoice[];
  if (!enabled || target.kind !== "file") items = [none("候補がありません")];
  else if (state === undefined || state.state === "loading") items = [none("読み込み中…")];
  else if (state.apps.length === 0) items = [none("候補がありません")];
  else {
    const path = target.path;
    items = state.apps.map((app) => ({
      label: app.isDefault ? `${app.name}（既定）` : app.name,
      command: { type: "open-with", path, appId: app.id },
      enabled: true,
    }));
  }
  return { kind: "submenu", label: OPEN_WITH_LABEL, enabled, items };
}

const SEPARATOR: TreeMenuEntry = { kind: "separator" };

/** 相対パスの親(`src/a.ts` → `src`、`a.ts` → ルート)。 */
function parentOf(path: string): string {
  const slash = path.lastIndexOf("/");
  return slash < 0 ? "" : path.slice(0, slash);
}

/** 新規作成・ペーストの置き場所: フォルダならその中、ファイルなら同じ階層、ルートと余白ならルート(FR-025、FR-027)。 */
export function creationParent(target: TreeMenuTarget): string {
  switch (target.kind) {
    case "folder":
      return target.path;
    case "file":
      return parentOf(target.path);
    case "root":
    case "blank":
      return "";
  }
}

/**
 * ツリーの右クリックのメニューを組み立てる。
 * - ファイル・フォルダ・ルート: 開く・Finder で表示 / パスをターミナルに挿入・新規ターミナル / 相対パス・絶対パスをコピー /
 *   切り取り・コピー・ペースト / 名称変更…・ゴミ箱に入れる / 新規ファイル…・新規フォルダ…(PRD §6.4 の Must の項目と区切り)
 * - ルートでは名称変更・複製・切り取り・ゴミ箱に入れるを無効にする(FR-035、AC-T23)。複製(T59e。FR-034)はキーを持たない
 * - `.md`・`.markdown` のファイルは「開く」がエディタになるので、そのすぐ下に「既定のアプリで開く」(キーなし)を足す
 *   (M4.8。ADR-015 の 4、AC-E01)
 * - 余白: 新規ファイル…・新規フォルダ… / 新規ターミナル / ペースト / Finder で表示・ルートの絶対パスをコピー /
 *   隠しファイルを表示・すべて折りたたむ
 * - 複数の項目を選んでいるとき(`context.multiple`)は、1 つの項目が相手の操作(複製を含む)を無効にする。切り取り・コピーと
 *   相対パス・絶対パスのコピー(改行区切り。T59d。FR-033)は選んだ項目の全部を相手にする。新規作成・ペースト・新規ターミナルは、メニューを開いた行を置き場所にして使える
 * - 「新規ターミナル」はフォルダならその中、ファイルなら同じ階層、ルートと余白ならルートで開く(新規作成と同じ決め方)。
 *   ⌘T(選択中のプロジェクトのルートで開く)とは開く場所が違うので、キーは出さない
 */
export function buildTreeMenu(target: TreeMenuTarget, context: TreeMenuContext): TreeMenuEntry[] {
  const item = (
    label: string,
    command: TreeMenuCommand,
    shortcutId: ShortcutCommandId | null,
    enabled = true,
  ): TreeMenuItem => ({
    kind: "command",
    label,
    command,
    enabled,
    shortcutId,
    shortcut: shortcutId === null ? null : shortcutLabel(context.shortcuts, shortcutId),
  });
  const parent = creationParent(target);
  const newItems = [
    item("新規ファイル…", { type: "new-file", parent }, "tree.new-file"),
    item("新規フォルダ…", { type: "new-folder", parent }, "tree.new-folder"),
  ];
  const paste = item("ペースト", { type: "paste", destination: parent }, "edit.paste");
  const newTerminal = item("新規ターミナル", { type: "new-terminal", folder: parent }, null);

  if (target.kind === "blank") {
    return [
      ...newItems,
      SEPARATOR,
      newTerminal,
      SEPARATOR,
      paste,
      SEPARATOR,
      item("Finder で表示", { type: "reveal", path: "" }, "tree.reveal-in-finder"),
      item("ルートの絶対パスをコピー", { type: "copy-path", path: "", style: "absolute" }, "tree.copy-absolute-path"),
      SEPARATOR,
      { ...item("隠しファイルを表示", { type: "toggle-hidden" }, null), checked: context.showHidden },
      item("すべて折りたたむ", { type: "collapse-all" }, null),
    ];
  }

  const path = target.kind === "root" ? "" : target.path;
  const one = context.multiple !== true;
  const movable = target.kind !== "root" && one;
  // 切り取り・コピーの相手。複数の選択ならその全部(ルートは選択に入らない)。
  const clipPaths = one ? [path] : (context.selectedPaths ?? []);
  const clippable = clipPaths.length > 0;
  const copyPathItem = (label: string, style: "relative" | "absolute", shortcutId: ShortcutCommandId) =>
    one
      ? item(label, { type: "copy-path", path, style }, shortcutId)
      : item(label, { type: "copy-paths", paths: clipPaths, style }, shortcutId, clippable);
  const external =
    target.kind === "file" && isMarkdownPath(path)
      ? [item("既定のアプリで開く", { type: "open-external", path }, null, one)]
      : [];
  return [
    item("開く", { type: "open", path }, "tree.open", one),
    ...external,
    openWithSubmenu(target, one, context.openWith),
    item("Finder で表示", { type: "reveal", path }, "tree.reveal-in-finder", one),
    SEPARATOR,
    item("パスをターミナルに挿入", { type: "insert-path", path }, "tree.insert-path", context.hasTab && one),
    newTerminal,
    SEPARATOR,
    copyPathItem("相対パスをコピー", "relative", "tree.copy-relative-path"),
    copyPathItem("絶対パスをコピー", "absolute", "tree.copy-absolute-path"),
    SEPARATOR,
    item("切り取り", { type: "cut", paths: clipPaths }, "edit.cut", target.kind !== "root" && clippable),
    item("コピー", { type: "copy", paths: clipPaths }, "edit.copy", clippable),
    paste,
    SEPARATOR,
    item("名称変更…", { type: "rename", path }, "tree.rename", movable),
    item("複製", { type: "duplicate", path }, null, movable),
    item("ゴミ箱に入れる", { type: "trash", path }, "tree.trash", movable),
    SEPARATOR,
    ...newItems,
  ];
}

/**
 * ショートカットのコマンドの ID を、その場所のメニューの同じ項目の操作にする(FR-024「同じ操作はショートカットでも」)。
 * メニューに無い・無効の項目なら null(何もしない)。ルートでの ⌘⌫ などはここで止まる(FR-035)。
 */
export function treeShortcutCommand(
  id: ShortcutCommandId,
  target: TreeMenuTarget,
  context: TreeMenuContext,
): TreeMenuCommand | null {
  for (const entry of buildTreeMenu(target, context)) {
    if (entry.kind === "command" && entry.shortcutId === id) return entry.enabled ? entry.command : null;
  }
  return null;
}
