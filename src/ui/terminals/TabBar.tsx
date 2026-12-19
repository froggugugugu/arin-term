import { type KeyboardEvent, type MouseEvent, useEffect, useRef, useState } from "react";

import { ariaKeyShortcuts, type ShortcutTable, shortcutLabel } from "../../logic/keys/shortcutTable";
import { moveMenuFocus } from "../../logic/menu/menuNavigation";
import { buildTabMenu, type TabMenuCommand, type TabRef, tabsToClose } from "../../logic/menu/tabMenu";
import { terminalTitle } from "../../logic/terminal/tabTitle";
import { projectColorStyle } from "../design/palette";
import { ContextMenu } from "../menu/ContextMenu";
import { useReorderDrag } from "../shell/useReorderDrag";
import { ATTENTION_LABEL } from "./TileTitleBar";
import type { EditorTab, EditorTabId, ProjectColor, TerminalTab, TerminalTabId } from "../snapshotTypes";
import { CloseIcon, FileIcon, PlusIcon } from "../tree/icons";
import { type InlineEditEnd, InlineNameInput } from "../tree/InlineNameInput";

interface TabBarProps {
  /** 選択中のプロジェクトのタブ(タブの順)。 */
  tabs: readonly TerminalTab[];
  /** 表示中のタブ。0 枚なら null。エディタを出しているとき(shownEditorId)はターミナルのタブは選ばれていない。 */
  activeId: TerminalTabId | null;
  /** 選択中のプロジェクトのエディタのタブ(開いた順。M4.8)。ターミナルのタブの後ろに並べる。 */
  editorTabs?: readonly EditorTab[];
  /** 出しているエディタ。無ければ null。 */
  shownEditorId?: EditorTabId | null;
  onSelectEditor?: (id: EditorTabId) => void;
  onCloseEditor?: (id: EditorTabId) => void;
  /** プロジェクトの表示名(ツールチップの「プロジェクト名: タブ名」)。 */
  projectName: string;
  /** プロジェクト色(タブの着色。FR-060)。 */
  color: ProjectColor;
  /** 要素の id の頭(useId)。タブの id は tabDomId で作る。 */
  idBase: string;
  /** ターミナルの置き場所(tabpanel)の id。 */
  panelId: string;
  /** 新しいタブを開けるか(見つからないプロジェクトでは開けない。設計書 §8)。 */
  canAdd: boolean;
  /** ショートカットの表(「+」と閉じるボタンのツールチップ・読み上げのキーを引く。部品にキーの文字列を書かない)。 */
  shortcuts: ShortcutTable;
  onSelect: (id: TerminalTabId) => void;
  onClose: (id: TerminalTabId) => void;
  onNew: () => void;
  /** ターミナルのタブをドラッグで動かした(ADR-019)。toIndex はターミナルのタブの中で動かしたあとの位置。 */
  onMoveTerminal?: (id: TerminalTabId, toIndex: number) => void;
  /** エディタのタブをドラッグで動かした(ADR-019)。toIndex はエディタのタブの中で動かしたあとの位置。 */
  onMoveEditor?: (id: EditorTabId, toIndex: number) => void;
  /** 右クリックのメニューでタブをまとめて閉じる(ADR-019)。動作中・未保存の確認は操作の側が出す。 */
  onCloseTabs?: (terminalIds: readonly TerminalTabId[], editorIds: readonly EditorTabId[]) => void;
  /** ターミナルのタブ名を手で変えた(T57d)。空なら自動の名前に戻す(Rust)。名前が変わったときだけ呼ぶ。 */
  onRenameTerminal?: (id: TerminalTabId, name: string) => void;
}

/** 開いている右クリックのメニュー(対象のタブと、開いた位置)。タブバーの余白で開いたなら対象は null。 */
interface TabMenuState {
  readonly target: TabRef | null;
  readonly x: number;
  readonly y: number;
}

/** タブの要素の id(tabpanel の aria-labelledby から指す)。ID に空白が入っても 1 語になるようにする。 */
export function tabDomId(idBase: string, terminalId: TerminalTabId): string {
  return `${idBase}-tab-${encodeURIComponent(terminalId)}`;
}

const TERMINAL_PREFIX = "terminal:";
const EDITOR_PREFIX = "editor:";
/** タブの並びの中の目印(ターミナルとエディタの ID が重なっても区別する)。 */
const terminalKey = (id: TerminalTabId) => `${TERMINAL_PREFIX}${id}`;
const editorKey = (id: EditorTabId) => `${EDITOR_PREFIX}${id}`;

/** 左右の矢印・Home・End をメニューの移動のキーに読み替える(タブは横に並ぶ)。 */
const MOVE_KEYS: Readonly<Record<string, string>> = {
  ArrowRight: "ArrowDown",
  ArrowLeft: "ArrowUp",
  Home: "Home",
  End: "End",
};

/**
 * タブバー(FR-044・FR-060・FR-061。設計書 §8「タブ表示」、§9.1 の Presentational)。
 * 選択中のプロジェクトのタブを順に並べ、右端に「+」(新規ターミナル)を置く。値とコールバックだけを受け取る。
 *
 * - 見た目は macOS のタブにならう: タブの間は細い区切り線、表示中のタブだけ明るい地に浮かせ、ほかは控えめな文字の色。
 *   各タブの名前の前に、カードと同じプロジェクト色の小さな丸い印を出す(FR-060。地は塗らない)
 * - タブは WAI-ARIA の tablist / tab。表示中は aria-selected、明るい地と太字で分かる(色だけに頼らない)。タブ名の文字を必ず出す
 * - 閉じるボタンは、表示中のタブとマウスを載せたタブだけに見せる(macOS のタブと同じ。見えないときも押せる場所は変えない)
 * - キーボード: 表示中のタブだけが Tab で止まり、左右の矢印・Home・End でタブを移る(端で反対側に回る)。
 *   Enter・Space で選ぶ(手動の切替。移るたびに Rust へ選択を送らない)。Delete・Backspace でそのタブを閉じる
 * - 閉じるボタンはマウス用で Tab では止まらない(キーボードでは Delete か ⌘W)。読み上げの名前は「「タブ名」を閉じる」
 * - タブが多いときはタブの列だけが横にスクロールし、「+」は常に見える。表示中のタブが変わると、見える位置までスクロールする
 * - 「+」のツールチップ(「新規ターミナル(⌘T)」)と読み上げのキー(aria-keyshortcuts)、閉じるボタンのツールチップのキーは
 *   表の terminal.new-tab・terminal.close-tab から引く(設定で替えると追従する。読めなければキーを出さない)
 * - エディタのタブ(M4.8。ADR-015 の 3・8)はターミナルのタブの後ろに開いた順で並ぶ。プロジェクト色の丸の代わりに文書の印を出し、
 *   未保存なら閉じるボタンの位置に「●」(マウスを載せると ×。macOS と同じ)。読み上げはタブの名前に「未保存」を足す。
 *   キーボードの移動・Delete はターミナルのタブと 1 つの並びとして扱う
 * - ターミナルのタブにアテンションの印があれば、名前の後ろにタイルと同じ小さな丸い印(バッジ)を出す(T57a。FR-045。
 *   読み上げの名前つき。付ける・消すのは Rust)
 * - ドラッグで並べ替える(ADR-019。src/ui/shell/useReorderDrag.ts)。ターミナルはターミナルの中、エディタはエディタの中だけ
 *   (「同じ種類の中だけ」)。閉じるボタンからは始めない。並びは Rust が持ち、写しで届く
 * - 右クリック(または Shift+F10)で「新規ターミナル」「タブを閉じる」「ほかのタブを閉じる」「これより右を閉じる」
 *   (src/logic/menu/tabMenu.ts)。「右」は見えている並び(ターミナル → エディタ)での右。タブの無いところ(余白と「+」)の
 *   右クリックは「新規ターミナル」だけ。ターミナルのタブでは最後に「名前を変更…」(T57d)
 * - タブ名(T57d・T57c。src/logic/terminal/tabTitle.ts): 手で付けた名前 → 前面のプロセス名 → 「ターミナル N」の順。
 *   ダブルクリックか「名前を変更…」で、タブの位置に名前の入力欄を出す(ツリーとカードと同じ InlineNameInput。Return で確定、
 *   Esc とフォーカスが外れたら取り消し。IME の変換中の Return では確定しない)。空で確定すると自動の名前に戻る
 */
export function TabBar({
  tabs,
  activeId,
  editorTabs = [],
  shownEditorId = null,
  onSelectEditor,
  onCloseEditor,
  projectName,
  color,
  idBase,
  panelId,
  canAdd,
  shortcuts,
  onSelect,
  onClose,
  onNew,
  onMoveTerminal,
  onMoveEditor,
  onCloseTabs,
  onRenameTerminal,
}: TabBarProps) {
  const newKey = shortcutLabel(shortcuts, "terminal.new-tab");
  const newAriaKey = ariaKeyShortcuts(shortcuts, "terminal.new-tab");
  const closeKey = shortcutLabel(shortcuts, "terminal.close-tab");
  const tabRefs = useRef(new Map<string, HTMLButtonElement>());
  // 表示中のタブ: エディタを出していればそのエディタ、無ければ表示中のターミナル。
  const selectedKey =
    shownEditorId !== null && editorTabs.some((t) => t.id === shownEditorId)
      ? editorKey(shownEditorId)
      : activeId === null
        ? null
        : terminalKey(activeId);
  const keys = [...tabs.map((t) => terminalKey(t.id)), ...editorTabs.map((t) => editorKey(t.id))];
  const order: TabRef[] = [
    ...tabs.map((t): TabRef => ({ kind: "terminal", id: t.id })),
    ...editorTabs.map((t): TabRef => ({ kind: "editor", id: t.id })),
  ];
  // Tab で止まるタブ: 表示中のタブ。表示中が並びに無ければ最初のタブ。
  const focusableKey = selectedKey !== null && keys.includes(selectedKey) ? selectedKey : (keys[0] ?? null);
  const [menu, setMenu] = useState<TabMenuState | null>(null);
  // 名前を入力しているターミナルのタブ(T57d。表示だけの状態なので部品の中に持つ)。
  // initial は入力欄を開いたときに出ていた名前(入力欄の初めの値)。
  const [renaming, setRenaming] = useState<{ id: TerminalTabId; initial: string } | null>(null);
  const startRename = (id: TerminalTabId) => {
    if (onRenameTerminal === undefined) return;
    const terminal = tabs.find((t) => t.id === id);
    if (terminal !== undefined) setRenaming({ id, initial: terminalTitle(terminal) });
  };
  const endRename = (terminal: TerminalTab, end: InlineEditEnd, name: string) => {
    const initial = renaming?.id === terminal.id ? renaming.initial : terminalTitle(terminal);
    setRenaming(null);
    // 確定は、開いたときの名前から変えたときだけ送る(前後の空白は Rust が除く)。変えずに Return を押しても、そのとき
    // 出ていた自動の名前(プロセス名)を手で付けた名前にしない(入力中にプロセス名が替わっても同じ)。
    // 取り消し(Esc・外れた)は何も呼ばない。
    if (end === "commit" && name.trim() !== initial) onRenameTerminal?.(terminal.id, name);
    // Return・Esc はタブへフォーカスを戻す(外れたときは移った先のまま)。ボタンは描き直したあとにできる。
    if (end !== "blur") requestAnimationFrame(() => tabRefs.current.get(terminalKey(terminal.id))?.focus());
  };
  const onReorderPointerDown = useReorderDrag({
    axis: "x",
    onReorder: (group, id, toIndex) => {
      if (group === "editor") onMoveEditor?.(id, toIndex);
      else onMoveTerminal?.(id, toIndex);
    },
  });
  const keyOf = (tab: TabRef) => (tab.kind === "editor" ? editorKey(tab.id) : terminalKey(tab.id));
  const openMenu = (target: TabRef | null, x: number, y: number) => setMenu({ target, x, y });
  const onTabContextMenu = (target: TabRef) => (event: MouseEvent<HTMLElement>) => {
    event.preventDefault();
    // タブバーの余白のメニュー(外側の要素)を重ねて開かない。
    event.stopPropagation();
    openMenu(target, event.clientX, event.clientY);
  };
  const onBarContextMenu = (event: MouseEvent<HTMLElement>) => {
    event.preventDefault();
    // 開いているメニュー(この要素の子として描く)の上の右クリックでは、余白のメニューに入れ替えない。
    if ((event.target as Element).closest('[role="menu"]') !== null) return;
    openMenu(null, event.clientX, event.clientY);
  };
  const closeMenu = (restoreFocus: boolean) => {
    const target = menu?.target ?? null;
    setMenu(null);
    if (!restoreFocus) return;
    // 余白で開いたメニューは戻り先のタブが無いので、Tab で止まるタブへ戻す(body に落とさない)。
    const key = target !== null ? keyOf(target) : focusableKey;
    if (key !== null) tabRefs.current.get(key)?.focus();
  };
  const runMenu = (command: TabMenuCommand) => {
    if (menu === null) return;
    const { target } = menu;
    closeMenu(true);
    if (command === "new-terminal") {
      onNew();
      return;
    }
    if (target === null) return;
    if (command === "rename") {
      if (target.kind === "terminal") startRename(target.id);
      return;
    }
    const { terminalIds, editorIds } = tabsToClose(order, target, command);
    onCloseTabs?.(terminalIds, editorIds);
  };

  useEffect(() => {
    if (selectedKey === null) return;
    tabRefs.current.get(selectedKey)?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [selectedKey]);

  const closeByKey = (key: string) => {
    if (key.startsWith(EDITOR_PREFIX)) onCloseEditor?.(key.slice(EDITOR_PREFIX.length));
    else onClose(key.slice(TERMINAL_PREFIX.length));
  };
  const refOf = (key: string) => (el: HTMLButtonElement | null) => {
    if (el === null) tabRefs.current.delete(key);
    else tabRefs.current.set(key, el);
  };

  const onListKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const ids = keys;
    const current = ids.findIndex((id) => tabRefs.current.get(id) === document.activeElement);
    if (current < 0) return;
    if ((event.key === "F10" && event.shiftKey) || event.key === "ContextMenu") {
      const target = order[current];
      const el = tabRefs.current.get(ids[current] ?? "");
      if (target === undefined || el === undefined) return;
      event.preventDefault();
      const rect = el.getBoundingClientRect();
      openMenu(target, rect.left + 8, rect.bottom);
      return;
    }
    if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      const id = ids[current];
      if (id === undefined) return;
      // 閉じるタブのボタンは写しで消えるので、先に隣のタブへフォーカスを移しておく(消えたあと body に落ちないように)。
      // 表示中のタブを閉じたときは、TerminalArea が次に表示するターミナルへ移し直す。
      const neighbor = ids[current + 1] ?? ids[current - 1];
      if (neighbor !== undefined) tabRefs.current.get(neighbor)?.focus();
      closeByKey(id);
      return;
    }
    const moveKey = MOVE_KEYS[event.key];
    if (moveKey === undefined) return;
    const next = moveMenuFocus(current, ids.length, moveKey);
    if (next === null) return;
    event.preventDefault();
    const id = ids[next];
    if (id !== undefined) tabRefs.current.get(id)?.focus();
  };

  return (
    <div className="tab-bar" data-testid="tab-bar" onContextMenu={onBarContextMenu}>
      <div
        role="tablist"
        aria-label="ターミナルのタブ"
        aria-orientation="horizontal"
        className="tab-bar__list"
        onKeyDown={onListKeyDown}
        onPointerDown={onReorderPointerDown}
      >
        {tabs.map((terminal) => {
          const key = terminalKey(terminal.id);
          const selected = key === selectedKey;
          const title = terminalTitle(terminal);
          if (renaming !== null && terminal.id === renaming.id) {
            const initial = renaming.initial;
            return (
              <div
                key={terminal.id}
                role="presentation"
                className={
                  selected
                    ? "tab-bar__item tab-bar__item--selected tab-bar__item--renaming project-colored"
                    : "tab-bar__item tab-bar__item--renaming project-colored"
                }
                style={projectColorStyle(color)}
                data-testid="tab-item-renaming"
                // 入力欄の上の押下で並べ替えのドラッグを始めない(src/ui/shell/useReorderDrag.ts)。
                data-reorder-ignore=""
              >
                <span className="tab-bar__tab">
                  <span className="project-dot tab-bar__dot" aria-hidden="true" />
                  <InlineNameInput
                    initialName={initial}
                    selection={{ start: 0, end: initial.length }}
                    label="タブの名前"
                    className="tab-name-input"
                    testId="tab-name-input"
                    onEnd={(end, name) => endRename(terminal, end, name)}
                  />
                </span>
              </div>
            );
          }
          return (
            <div
              key={terminal.id}
              role="presentation"
              className={selected ? "tab-bar__item tab-bar__item--selected project-colored" : "tab-bar__item project-colored"}
              style={projectColorStyle(color)}
              data-testid="tab-item"
              data-reorder-group="terminal"
              data-reorder-id={terminal.id}
              onContextMenu={onTabContextMenu({ kind: "terminal", id: terminal.id })}
            >
              <button
                ref={refOf(key)}
                type="button"
                role="tab"
                id={tabDomId(idBase, terminal.id)}
                className="tab-bar__tab"
                aria-selected={selected}
                aria-controls={selected ? panelId : undefined}
                aria-keyshortcuts="Delete"
                tabIndex={key === focusableKey ? 0 : -1}
                title={`${projectName}: ${title}`}
                onClick={() => {
                  if (!selected) onSelect(terminal.id);
                }}
                onDoubleClick={() => {
                  startRename(terminal.id);
                }}
              >
                <span className="project-dot tab-bar__dot" aria-hidden="true" />
                <span className="tab-bar__label">{title}</span>
                {terminal.attention && (
                  <span
                    className="attention-dot tab-bar__attention"
                    role="img"
                    aria-label={ATTENTION_LABEL}
                    data-testid="tab-attention"
                  />
                )}
              </button>
              <button
                type="button"
                className="tab-bar__close"
                data-reorder-ignore=""
                aria-label={`「${title}」を閉じる`}
                title={closeKey === null ? "タブを閉じる" : `タブを閉じる(${closeKey})`}
                tabIndex={-1}
                onClick={() => onClose(terminal.id)}
              >
                <CloseIcon />
              </button>
            </div>
          );
        })}
        {editorTabs.map((editor) => {
          const key = editorKey(editor.id);
          const selected = key === selectedKey;
          const classes = ["tab-bar__item", "tab-bar__item--editor"];
          if (selected) classes.push("tab-bar__item--selected");
          if (editor.dirty) classes.push("tab-bar__item--dirty");
          return (
            <div
              key={key}
              role="presentation"
              className={classes.join(" ")}
              data-testid="editor-tab-item"
              data-reorder-group="editor"
              data-reorder-id={editor.id}
              onContextMenu={onTabContextMenu({ kind: "editor", id: editor.id })}
            >
              <button
                ref={refOf(key)}
                type="button"
                role="tab"
                id={tabDomId(idBase, editor.id)}
                className="tab-bar__tab"
                aria-selected={selected}
                aria-controls={selected ? panelId : undefined}
                aria-keyshortcuts="Delete"
                aria-label={editor.dirty ? `${editor.label}(未保存)` : editor.label}
                tabIndex={key === focusableKey ? 0 : -1}
                title={`${projectName}: ${editor.path}`}
                onClick={() => {
                  if (!selected) onSelectEditor?.(editor.id);
                }}
              >
                <FileIcon className="tab-bar__doc" />
                <span className="tab-bar__label">{editor.label}</span>
              </button>
              <button
                type="button"
                className="tab-bar__close"
                data-reorder-ignore=""
                aria-label={`「${editor.label}」を閉じる`}
                title={closeKey === null ? "タブを閉じる" : `タブを閉じる(${closeKey})`}
                tabIndex={-1}
                onClick={() => onCloseEditor?.(editor.id)}
              >
                {editor.dirty && (
                  <span className="tab-bar__dirty" aria-hidden="true" data-testid="editor-tab-dirty">
                    ●
                  </span>
                )}
                <CloseIcon />
              </button>
            </div>
          );
        })}
      </div>
      <button
        type="button"
        className="tab-bar__new"
        aria-label="新規ターミナル"
        aria-keyshortcuts={newAriaKey ?? undefined}
        title={newKey === null ? "新規ターミナル" : `新規ターミナル(${newKey})`}
        disabled={!canAdd}
        onClick={onNew}
      >
        <PlusIcon />
      </button>
      {menu !== null && (
        <ContextMenu
          key={`${menu.target?.kind ?? "bar"}:${menu.target?.id ?? ""}:${menu.x}:${menu.y}`}
          label="タブ"
          entries={buildTabMenu(order, menu.target, canAdd)}
          x={menu.x}
          y={menu.y}
          onClose={closeMenu}
          onSelect={runMenu}
        />
      )}
    </div>
  );
}
