import type { KeyboardEvent, MouseEvent, Ref } from "react";

import { projectColorStyle } from "../design/palette";
import { ATTENTION_LABEL } from "../terminals/TileTitleBar";
import { type InlineEditEnd, InlineNameInput } from "../tree/InlineNameInput";
import type { ProjectCard as ProjectCardValue } from "../snapshotTypes";

interface ProjectCardProps {
  project: ProjectCardValue;
  selected: boolean;
  /** どれかのタブにアテンションの印があるか(T57a。FR-045)。 */
  attention?: boolean;
  /** クリック・Enter・Space。 */
  onSelect: () => void;
  /** 右クリック・Shift+F10 で、メニューを開く位置(画面の CSS ピクセル)。 */
  onOpenMenu: (position: { x: number; y: number }) => void;
  buttonRef?: Ref<HTMLButtonElement>;
  /** 表示名を入力中か(T58a。FR-005)。真なら名前の位置に入力欄を出す。 */
  renaming?: boolean;
  /** 名前の入力を閉じた(commit のときだけ name に入力した文字列)。 */
  onRenameEnd?: (end: InlineEditEnd, name: string) => void;
}

/**
 * プロジェクトのカード 1 枚(FR-008。1 行)。macOS のサイドバーの項目にならい、プロジェクト色の小さな丸い印と名前を並べる
 * (FR-060。印の色はツリーのヘッダ・タブの印と同じ)。
 * 表示用のパス(`~` 省略)はツールチップに出し、カードには常時出さない(C-03・C-25)。
 * 選択中は aria-current と角の丸い淡い塗り・太字で、見つからないは「見つかりません」の文字で示す(色だけに頼らない)。
 * どれかのタブにアテンションの印があれば、名前の後ろにタイルと同じ小さな丸い印を出す(FR-045。読み上げの名前つき)。
 * 表示名の入力中(T58a。FR-005)は、ボタンの代わりに同じ形の行を出し、名前の位置にツリーと同じ入力欄を置く
 * (Return で確定・Esc とフォーカスが外れたら取り消し。IME の変換中の Return では確定しない)。名前は全体を選んで始める。
 * 実行中の印(FR-012)とブランチ名(FR-011)は M6。
 */
export function ProjectCard({
  project,
  selected,
  attention = false,
  onSelect,
  onOpenMenu,
  buttonRef,
  renaming = false,
  onRenameEnd,
}: ProjectCardProps) {
  const onContextMenu = (event: MouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
    onOpenMenu({ x: event.clientX, y: event.clientY });
  };
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if ((event.key === "F10" && event.shiftKey) || event.key === "ContextMenu") {
      event.preventDefault();
      const rect = event.currentTarget.getBoundingClientRect();
      onOpenMenu({ x: rect.left + 8, y: rect.bottom });
    }
  };
  const classes = ["project-card", "project-colored"];
  if (selected) classes.push("project-card--selected");
  if (project.missing) classes.push("project-card--missing");

  if (renaming) {
    return (
      <div
        className={[...classes, "project-card--renaming"].join(" ")}
        data-testid="project-card-renaming"
        data-project-id={project.id}
        // 入力欄の上の押下で並べ替えのドラッグを始めない(src/ui/shell/useReorderDrag.ts)。
        data-reorder-ignore=""
        style={projectColorStyle(project.color)}
      >
        <span className="project-dot" aria-hidden="true" />
        <InlineNameInput
          initialName={project.name}
          selection={{ start: 0, end: project.name.length }}
          label="プロジェクトの名前"
          className="project-name-input"
          testId="project-name-input"
          onEnd={(end, name) => onRenameEnd?.(end, name)}
        />
      </div>
    );
  }

  return (
    <button
      ref={buttonRef}
      type="button"
      className={classes.join(" ")}
      data-testid="project-card"
      data-project-id={project.id}
      aria-current={selected ? "true" : undefined}
      title={project.displayPath}
      style={projectColorStyle(project.color)}
      onClick={onSelect}
      onContextMenu={onContextMenu}
      onKeyDown={onKeyDown}
    >
      <span className="project-dot" aria-hidden="true" />
      <span className="project-card__name">{project.name}</span>
      {attention && (
        <span
          className="attention-dot project-card__attention"
          role="img"
          aria-label={ATTENTION_LABEL}
          data-testid="card-attention"
        />
      )}
      {project.missing && <span className="project-card__badge">見つかりません</span>}
    </button>
  );
}
