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
  /** どれかのタブで、シェル以外のプログラムが前面で動いているか(T57b。FR-012)。 */
  running?: boolean;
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

/** 実行中の印の読み上げの名前(T57b)。 */
export const RUNNING_LABEL = "実行中";

/**
 * プロジェクトのカード 1 枚(FR-008。1 行)。macOS のサイドバーの項目にならい、プロジェクト色の小さな丸い印と名前を並べる
 * (FR-060。印の色はツリーのヘッダ・タブの印と同じ)。
 * 表示用のパス(`~` 省略)はツールチップに出し、カードには常時出さない(C-03・C-25)。
 * 選択中は aria-current と角の丸い淡い塗り・太字で、見つからないは「見つかりません」の文字で示す(色だけに頼らない)。
 * どれかのタブにアテンションの印があれば、名前の後ろにタイルと同じ小さな丸い印を出す(FR-045。読み上げの名前つき)。
 * 表示名の入力中(T58a。FR-005)は、ボタンの代わりに同じ形の行を出し、名前の位置にツリーと同じ入力欄を置く
 * (Return で確定・Esc とフォーカスが外れたら取り消し。IME の変換中の Return では確定しない)。名前は全体を選んで始める。
 * どれかのタブでシェル以外が前面で動いていれば、名前の後ろに小さな輪の印を出す(FR-012。T57b)。アテンションの塗った青い点と
 * 形(輪)と色(控えめな灰色)で見分け、読み上げの名前を付ける。両方あるときは実行中を先、アテンションを後ろに並べる。
 * ルートが git のリポジトリなら、名前の横にブランチ名(切り離した HEAD は短いハッシュ)を小さく淡い文字で出す(FR-011。T57e)。
 * 幅が足りなければブランチ名から先に縮め、省略記号で切る(全文はツールチップ)。テキストとして差し込む。
 */

export function ProjectCard({
  project,
  selected,
  attention = false,
  running = false,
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
      <span className="project-card__label">
        <span className="project-card__name">{project.name}</span>
        {project.branch !== null && (
          <span className="project-card__branch" title={`ブランチ: ${project.branch}`} data-testid="card-branch">
            {project.branch}
          </span>
        )}
      </span>
      {running && (
        <span className="running-ring" role="img" aria-label={RUNNING_LABEL} title={RUNNING_LABEL} data-testid="card-running" />
      )}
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
