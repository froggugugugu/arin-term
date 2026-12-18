import "./ProjectCardList.css";

import { type KeyboardEvent, type MouseEvent, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useStore } from "zustand";

import { buildCardMenu } from "../../logic/menu/cardMenu";
import type { Actions } from "../../state/actions";
import { projectAttentionIds, projectRunningIds } from "../../state/selectors";
import type { AppStore } from "../../state/appStore";
import type { UiStore } from "../../state/uiStore";
import { ContextMenu, type ContextMenuEntry } from "../menu/ContextMenu";
import { projectColorStyle } from "../design/palette";
import { requestTerminalFocus, terminalDropZoneAt } from "../tree/dropZones";
import { PlusIcon } from "../tree/icons";
import { runCardMenuCommand } from "../menu/runCardMenuCommand";
import { type ReorderOutsideDrop, useReorderDrag } from "../shell/useReorderDrag";
import type { ProjectId } from "../snapshotTypes";
import { ProjectCard } from "./ProjectCard";

/** カーソルから写しの左上までのずれ(ツリーのドラッグの写しと同じ。落とし先を隠さない)。 */
const GHOST_OFFSET = { x: 10, y: 12 };

/** カード以外の場所の右クリックのメニュー。見出しの + と同じ操作だけを出す。 */
const AREA_MENU: readonly ContextMenuEntry<"add-project">[] = [
  { kind: "command", label: "フォルダを追加…", command: "add-project" },
];

interface ProjectCardListProps {
  store: AppStore;
  ui: UiStore;
  actions: Actions;
}

/**
 * 左ペイン上段(FR-001・FR-008)。小見出し「プロジェクト」と、その右の「フォルダを追加」(+ のアイコンのボタン)、
 * カードの一覧(多いときは一覧だけがスクロールする)。Finder のサイドバーの見出しと項目にならう。
 * プロジェクトが 0 件なら、一覧の代わりに案内と文言のある「フォルダを追加」のボタンを出す(空の状態の主操作。
 * 設計書 §8「プロジェクト 0 件」)。そのときは見出しの + を出さない(同じ名前のボタンを 2 つにしない)。
 * カードは上下の矢印でも移れる。カードの右クリック(または Shift+F10)で、src/logic/menu の buildCardMenu の項目をそのままメニューに出す。
 * カード以外の場所(見出し・一覧の余白・0 件の案内)の右クリックでは「フォルダを追加…」だけのメニューを出す。
 * カードはドラッグで並べ替えられる(ADR-019。src/ui/shell/useReorderDrag.ts)。並びは Rust が持ち、写しで届く。
 * カードをターミナルの上へドラッグして離すと、そのプロジェクトのルートの絶対パスをターミナルの入力行に挿入する
 * (ADR-023。文字列は Rust が作る。Enter は送らない)。ターミナルの上では、カーソルに色の印と名前の写しが付く。
 * 見つからないプロジェクトのカードは落とせない(ターミナルを強調しない)。
 * メニューの「名前を変更…」でカードの位置に名前の入力欄を出す(T58a。FR-005。確定は actions.renameProject)。
 */
export function ProjectCardList({ store, ui, actions }: ProjectCardListProps) {
  const projects = useStore(store, (s) => s.snapshot?.projects ?? null);
  const selectedId = useStore(store, (s) => s.snapshot?.selectedProjectId ?? null);
  // 写しは届くたびに丸ごと替わるので、写しが替わったときだけ数え直す。
  const snapshot = useStore(store, (s) => s.snapshot);
  const attentionIds = useMemo(() => projectAttentionIds(snapshot), [snapshot]);
  const runningIds = useMemo(() => projectRunningIds(snapshot), [snapshot]);
  const cardMenu = useStore(ui, (s) => s.cardMenu);
  const renamingId = useStore(ui, (s) => s.cardRename);
  const cardRefs = useRef(new Map<ProjectId, HTMLButtonElement>());
  // カード以外の場所の右クリックのメニュー(開いた位置)。表示だけの状態なので部品の中に持つ。
  const [areaMenu, setAreaMenu] = useState<{ x: number; y: number } | null>(null);

  const list = projects ?? [];
  const menuProject = cardMenu === null ? undefined : list.find((p) => p.id === cardMenu.projectId);

  // 上下の矢印でカードを移る(macOS の既定では Tab がボタンに止まらないため。端では止まる)。
  const onListKeyDown = (event: KeyboardEvent<HTMLUListElement>) => {
    const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (step === 0) return;
    const ids = list.map((p) => p.id);
    const current = ids.findIndex((id) => cardRefs.current.get(id) === document.activeElement);
    if (current < 0) return;
    event.preventDefault();
    const next = ids[Math.min(ids.length - 1, Math.max(0, current + step))];
    if (next !== undefined) cardRefs.current.get(next)?.focus();
  };

  const closeMenu = (restoreFocus: boolean) => {
    const id = ui.getState().cardMenu?.projectId;
    ui.getState().closeCardMenu();
    if (restoreFocus && id !== undefined) cardRefs.current.get(id)?.focus();
  };

  const addProject = () => void actions.addProjectByDialog();

  // ターミナルの上へドラッグしているカード(写しを出す)。写しの位置は描き直さずに ref で直接動かす。
  const [insertingId, setInsertingId] = useState<ProjectId | null>(null);
  const ghostRef = useRef<HTMLDivElement>(null);
  const ghostPositionRef = useRef({ x: 0, y: 0 });
  const outside = useMemo<ReorderOutsideDrop>(
    () => ({
      zoneAt: (x, y, id) => {
        const project = store.getState().snapshot?.projects.find((p) => p.id === id);
        if (project === undefined || project.missing) return null;
        return terminalDropZoneAt(x, y)?.element ?? null;
      },
      onChange: setInsertingId,
      onMove: (x, y) => {
        const position = { x: x + GHOST_OFFSET.x, y: y + GHOST_OFFSET.y };
        ghostPositionRef.current = position;
        const ghost = ghostRef.current;
        if (ghost !== null) ghost.style.transform = `translate3d(${position.x}px, ${position.y}px, 0)`;
      },
      onDrop: (id, zone) => {
        const terminalId = zone.dataset.terminalId;
        if (terminalId === undefined || terminalId === "") return;
        // 挿入のあと、落とした先をフォーカス中のタイルにし、続けて入力できるよう入力のフォーカスも移す
        // (ツリーの項目を落としたときと同じ。FileTreeView)。
        void actions.insertProjectPath(id, terminalId).then(() => actions.focusTile(terminalId));
        requestAnimationFrame(() => requestTerminalFocus(zone));
      },
    }),
    [store, actions],
  );
  const onReorderPointerDown = useReorderDrag({
    axis: "y",
    onReorder: (_group, id, toIndex) => void actions.moveProject(id, toIndex),
    outside,
  });
  const insertingProject = insertingId === null ? undefined : list.find((p) => p.id === insertingId);

  // カード以外の場所(見出し・一覧の余白・0 件の案内)の右クリック。カードは自分のメニューを開いて既定の動作を止めるので、
  // 止められていなければここで開く。
  const onPaneContextMenu = (event: MouseEvent<HTMLDivElement>) => {
    if (event.defaultPrevented) return;
    event.preventDefault();
    if (ui.getState().cardMenu !== null) ui.getState().closeCardMenu();
    setAreaMenu({ x: event.clientX, y: event.clientY });
  };

  return (
    <div className="card-list-pane" onContextMenu={onPaneContextMenu}>
      <div className="sidebar-section">
        <h2 className="sidebar-section__title">プロジェクト</h2>
        {list.length > 0 && (
          <button
            type="button"
            className="icon-button sidebar-section__action"
            aria-label="フォルダを追加"
            title="フォルダを追加…"
            onClick={addProject}
          >
            <PlusIcon />
          </button>
        )}
      </div>
      {list.length === 0 ? (
        <div className="projects-empty" data-testid="projects-empty">
          <p className="projects-empty__title">プロジェクトがありません</p>
          <p className="projects-empty__hint">フォルダを追加すると、そのフォルダでターミナルが開きます。</p>
          <button type="button" className="button projects-empty__action" onClick={addProject}>
            フォルダを追加
          </button>
        </div>
      ) : (
        <ul
          className="card-list"
          data-testid="card-list"
          aria-label="プロジェクト一覧"
          onKeyDown={onListKeyDown}
          onPointerDown={onReorderPointerDown}
        >
          {list.map((project) => {
            const selected = project.id === selectedId;
            return (
              <li
                key={project.id}
                className="card-list__item"
                data-reorder-group="project"
                data-reorder-id={project.id}
              >
                <ProjectCard
                  project={project}
                  selected={selected}
                  attention={attentionIds.has(project.id)}
                  running={runningIds.has(project.id)}
                  renaming={project.id === renamingId}
                  onRenameEnd={(end, name) => {
                    ui.getState().closeCardRename();
                    // 確定は名前が変わったときだけ送る(前後の空白は Rust が除く)。取り消し(Esc・外れた)は何も呼ばない。
                    if (end === "commit" && name.trim() !== project.name) void actions.renameProject(project.id, name);
                    // Return・Esc はカードへフォーカスを戻す(外れたときは移った先のまま)。ボタンは描き直したあとにできる。
                    if (end !== "blur") requestAnimationFrame(() => cardRefs.current.get(project.id)?.focus());
                  }}
                  buttonRef={(el) => {
                    if (el === null) cardRefs.current.delete(project.id);
                    else cardRefs.current.set(project.id, el);
                  }}
                  onSelect={() => {
                    if (!selected) void actions.selectProject(project.id);
                  }}
                  onOpenMenu={(position) => ui.getState().openCardMenu(project.id, position)}
                />
              </li>
            );
          })}
        </ul>
      )}
      {cardMenu !== null && menuProject !== undefined && (
        <ContextMenu
          key={`${cardMenu.projectId}:${cardMenu.x}:${cardMenu.y}`}
          label={menuProject.name}
          entries={buildCardMenu({ missing: menuProject.missing, color: menuProject.color })}
          x={cardMenu.x}
          y={cardMenu.y}
          onClose={closeMenu}
          onSelect={(command) => {
            closeMenu(true);
            void runCardMenuCommand(actions, ui, menuProject.id, command);
          }}
        />
      )}
      {insertingProject !== undefined &&
        // 飾りなので読み上げない。ペインの overflow で切られないよう body の直下に置く(TreeDragGhost と同じ)。
        createPortal(
          <div
            ref={ghostRef}
            className="project-drag-ghost project-colored"
            data-testid="project-drag-ghost"
            aria-hidden="true"
            style={{
              ...projectColorStyle(insertingProject.color),
              transform: `translate3d(${ghostPositionRef.current.x}px, ${ghostPositionRef.current.y}px, 0)`,
            }}
          >
            <span className="project-dot" />
            <span className="project-drag-ghost__name">{insertingProject.name}</span>
          </div>,
          document.body,
        )}
      {areaMenu !== null && (
        <ContextMenu
          key={`area:${areaMenu.x}:${areaMenu.y}`}
          label="プロジェクト"
          entries={AREA_MENU}
          x={areaMenu.x}
          y={areaMenu.y}
          onClose={() => setAreaMenu(null)}
          onSelect={() => {
            setAreaMenu(null);
            addProject();
          }}
        />
      )}
    </div>
  );
}
