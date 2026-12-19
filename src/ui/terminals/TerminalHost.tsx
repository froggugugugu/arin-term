import { type MouseEvent, useEffect, useRef, useState } from "react";

import { createCoalescer } from "../../logic/coalesce";
import { buildTerminalMenu, type TerminalMenuChoice } from "../../logic/menu/terminalMenu";
import type { TerminalId } from "../../terminal/engine";
import type { TerminalManager, TerminalMenuContext } from "../../terminal/TerminalManager";
import { ContextMenu } from "../menu/ContextMenu";
import { TERMINAL_FOCUS_REQUEST, terminalDropZoneAttributes } from "../tree/dropZones";
import { TerminalFindBar } from "./TerminalFindBar";

/** 置き場所の大きさの変化がこの時間だけ止んだら、寸法を合わせ直す(ウィンドウのドラッグ中に PTY へ寸法を送り続けない)。 */
export const RESIZE_SETTLE_MS = 50;

interface TerminalHostProps {
  manager: TerminalManager;
  terminalId: TerminalId;
  /**
   * 右クリックのメニューの「新規ターミナル」で呼ぶ(このターミナルのプロジェクトに開く)。渡さなければ項目を出さない
   * (持ち主のプロジェクトが無いターミナル)。
   */
  onNewTerminal?: (() => void) | undefined;
  /** 新しいターミナルを開けるか(見つからないプロジェクトでは開けないので、項目を薄くする)。既定は開ける。 */
  canAddTerminal?: boolean;
}

/**
 * ターミナルの置き場所(設計書 §9.1)。置き場所の要素だけを描き、サーフェスの要素の付け外しは TerminalManager が行う。
 * React はこの要素の中身を管理しない(子を描かない)ので、再描画や部品の付け外しでターミナルが作り直されない(ADR-003)。
 * ツリーのドラッグの落とし先の目印(data-drop-zone・data-terminal-id)を付け、落としたあとのフォーカスの求め
 * (TERMINAL_FOCUS_REQUEST)を受けてこのターミナルにフォーカスを移す(T43d。xterm.js の要素には手を入れない)。
 * 真ん中クリックは xterm.js より先に(捕捉の段階で)受け、持っている選択を貼る。右クリックはコピー・ペースト・新規ターミナルのメニューを出す
 * (どちらも、マウスを使うアプリが動いているあいだは Option を押していなければアプリに渡す。ADR-020)。
 * 検索のキー(表の terminal.find。既定 ⌘F)を押すと、右上に検索の帯を出す(T61a。親の要素が position: relative)。
 */
export function TerminalHost({ manager, terminalId, onNewTerminal, canAddTerminal = true }: TerminalHostProps) {
  const slotRef = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState<{
    readonly terminalId: TerminalId;
    readonly x: number;
    readonly y: number;
    readonly context: TerminalMenuContext;
  } | null>(null);
  /** 検索の帯(T61a)。開いているターミナルの ID と、入力欄へ移り直す印。 */
  const [find, setFind] = useState<{ readonly terminalId: TerminalId; readonly focusToken: number } | null>(null);

  // このターミナルの上で検索のキー(表の terminal.find)を押したら帯を開く。開いていれば入力欄へ移り直す。
  useEffect(
    () =>
      manager.onFindRequested(terminalId, () =>
        setFind((current) => ({
          terminalId,
          focusToken: current !== null && current.terminalId === terminalId ? current.focusToken + 1 : 0,
        })),
      ),
    [manager, terminalId],
  );

  useEffect(() => {
    const slot = slotRef.current;
    if (slot === null) return;
    const detach = manager.attach(terminalId, slot);
    const refit = createCoalescer(
      () => manager.fit(terminalId),
      (run) => {
        const timer = setTimeout(run, RESIZE_SETTLE_MS);
        return () => clearTimeout(timer);
      },
    );
    const observer = new ResizeObserver(() => refit.request());
    observer.observe(slot);
    const onFocusRequest = () => manager.focus(terminalId);
    slot.addEventListener(TERMINAL_FOCUS_REQUEST, onFocusRequest);
    // xterm.js の要素(この中)より先に受けるため、捕捉の段階で聞く。受けたら xterm.js へは伝えない。
    const onMouseDown = (event: globalThis.MouseEvent) => {
      if (event.button !== 1) return;
      if (!manager.handleMiddleClick(terminalId, event.altKey)) return;
      event.preventDefault();
      event.stopPropagation();
    };
    slot.addEventListener("mousedown", onMouseDown, true);
    // 右クリックをアプリに渡すとき(マウスを使うアプリが動いていて Option を押していない)は、xterm.js の右クリックの
    // 語の選択もさせない(マウスの報告のモードを見ずに語を選び、持っている選択を上書きしてしまう)。
    // ここで伝わりを止めると文書の標準のメニューの抑止(contextMenuGuard)にも届かないので、既定の動作もここで止める。
    const onContextMenuCapture = (event: globalThis.MouseEvent) => {
      if (manager.terminalMenuFor(terminalId, event.altKey) !== null) return;
      event.preventDefault();
      event.stopPropagation();
    };
    slot.addEventListener("contextmenu", onContextMenuCapture, true);
    return () => {
      slot.removeEventListener("contextmenu", onContextMenuCapture, true);
      slot.removeEventListener("mousedown", onMouseDown, true);
      slot.removeEventListener(TERMINAL_FOCUS_REQUEST, onFocusRequest);
      observer.disconnect();
      refit.cancel();
      detach();
    };
  }, [manager, terminalId]);

  // 右クリックの単語の選択(xterm.js が中の要素で行う)が済んでから届く。
  const onContextMenu = (event: MouseEvent<HTMLDivElement>) => {
    event.preventDefault();
    const context = manager.terminalMenuFor(terminalId, event.altKey);
    if (context === null) return;
    setMenu({ terminalId, x: event.clientX, y: event.clientY, context });
  };
  const closeMenu = (restoreFocus: boolean) => {
    setMenu(null);
    if (restoreFocus) manager.focus(terminalId);
  };
  const runMenu = (command: TerminalMenuChoice) => {
    if (menu === null) return;
    closeMenu(true);
    if (command === "new-terminal") {
      // 開いたタブへは、写しが届いたあとに TerminalArea がフォーカスを移す。
      onNewTerminal?.();
      return;
    }
    void manager.runTerminalMenu(menu.terminalId, command, menu.context);
  };
  // 同じ部品に別のターミナルが渡されたら、前のターミナルのメニューと検索の帯は出さない。
  const shownMenu = menu !== null && menu.terminalId === terminalId ? menu : null;
  const shownFind = find !== null && find.terminalId === terminalId ? find : null;

  return (
    <>
      <div
        ref={slotRef}
        className="terminal-host"
        data-testid="terminal-host"
        onContextMenu={onContextMenu}
        {...terminalDropZoneAttributes(terminalId)}
      />
      {shownFind !== null && (
        <TerminalFindBar
          manager={manager}
          terminalId={terminalId}
          focusToken={shownFind.focusToken}
          onClose={() => {
            setFind(null);
            manager.focus(terminalId);
          }}
        />
      )}
      {shownMenu !== null && (
        <ContextMenu
          key={`${shownMenu.x}:${shownMenu.y}`}
          label="ターミナル"
          entries={buildTerminalMenu(
            shownMenu.context.selection !== "",
            onNewTerminal === undefined ? undefined : canAddTerminal,
          )}
          x={shownMenu.x}
          y={shownMenu.y}
          onClose={closeMenu}
          onSelect={runMenu}
        />
      )}
    </>
  );
}
