import { type CSSProperties, type MouseEvent, memo } from "react";

import { renameSelectionRange } from "../../logic/tree/renameSelection";
import type { TreeRow as TreeRowValue } from "../../logic/tree/treeModel";
import { ChevronIcon, FileIcon, FolderIcon, LinkBadgeIcon } from "./icons";
import { type InlineEditEnd, InlineNameInput } from "./InlineNameInput";

export interface TreeRowProps {
  row: TreeRowValue;
  /** 要素の ID(ツリーの aria-activedescendant が指す)。 */
  id: string;
  selected: boolean;
  /** クリック(選択)。⌘ は選択に足す・外す、⇧ は範囲(呼び出し側が決める)。 */
  onSelect: (path: string, modifiers: { readonly metaKey: boolean; readonly shiftKey: boolean }) => void;
  /** 開閉の印のクリック(開閉だけ。選択は変えない)。 */
  onToggle: (path: string) => void;
  /** ダブルクリック(フォルダは開閉、それ以外は既定のアプリで開く。【仮定】6)。 */
  onActivate: (row: TreeRowValue) => void;
  /** 名称変更の入力中か(名前の位置に入力欄を出す。T43c)。 */
  renaming?: boolean;
  /** 名称変更の入力を閉じた(renaming のときだけ呼ばれる)。 */
  onRenameEnd?: ((end: InlineEditEnd, name: string) => void) | undefined;
  /** ドラッグ中で、ここに落とせる(このフォルダへ移す・写す。T43d)。 */
  dropActive?: boolean;
  /** 最近変わった(自身か、閉じた中の項目。T59b)。行の右端に小さな点を出す。 */
  changed?: boolean;
}

/** 最近変わった項目の目印の読み上げの名前(色だけに頼らない。T59b)。 */
export const RECENTLY_CHANGED_LABEL = "最近変更";

/** フォルダとして描く種類(フォルダへのリンクもフォルダのアイコン。開閉はしない)。 */
const isFolderKind = (kind: TreeRowValue["kind"]) => kind === "directory" || kind === "directoryLink";
const isLinkKind = (kind: TreeRowValue["kind"]) => kind === "directoryLink" || kind === "fileLink";

/**
 * ツリーの 1 行(Presentational。設計書 §9.1)。字下げ・開閉の印・アイコン・名前を出す。名前は文字として差し込む
 * (HTML として解釈させない。設計書 §12)。高さは --tree-row-height で固定(仮想スクロールの窓の計算と同じ値)。
 * 同じ props なら描き直さない(memo)。スクロールで窓が動いても、窓に残った行は描き直さない。
 * 選択の塗りの色(フォーカスの有無)は、ツリーの data-focused を CSS が見て決める(行の props にしない)。
 * 右クリックとドラッグ(pointer のイベント。T43d)はツリー(FileTreeView)が data-path と data-kind で対象を引いて受ける。
 * ドラッグ中に落とせる先のフォルダの行は data-drop-active で強調する(TreeDrag.css)。
 * 名称変更の入力中は、名前の代わりに入力欄を出す(行の高さは変えない。T43c)。
 * 最近変わった行は右端に小さな点を出す(読み上げの名前つき。T59b)。
 */
export const TreeRow = memo(function TreeRow({
  row,
  id,
  selected,
  onSelect,
  onToggle,
  onActivate,
  renaming = false,
  onRenameEnd,
  dropActive = false,
  changed = false,
}: TreeRowProps) {
  const onToggleClick = (event: MouseEvent) => {
    event.stopPropagation();
    onToggle(row.path);
  };
  const onDoubleClick = (event: MouseEvent) => {
    // 開閉の印の上のダブルクリックは、2 回のクリックで開閉済み。
    if ((event.target as Element).closest(".tree-row__chevron") !== null) return;
    // ⌘・⇧ を押したままの 2 回のクリックは選択の操作(開かない)。
    if (event.metaKey || event.shiftKey) return;
    onActivate(row);
  };
  const classes = ["tree-row"];
  if (selected) classes.push("tree-row--selected");
  if (renaming) classes.push("tree-row--editing");
  if (dropActive) classes.push("tree-row--drop-target");

  return (
    <div
      id={id}
      role="treeitem"
      className={classes.join(" ")}
      data-testid="tree-row"
      data-path={row.path}
      data-kind={row.kind}
      data-drop-active={dropActive ? "true" : undefined}
      aria-level={row.depth + 2}
      aria-selected={selected}
      aria-expanded={row.expandable ? row.expanded : undefined}
      aria-busy={row.loading ? true : undefined}
      title={row.name}
      style={{ "--tree-depth": row.depth } as CSSProperties}
      onClick={(event) => onSelect(row.path, { metaKey: event.metaKey, shiftKey: event.shiftKey })}
      onDoubleClick={onDoubleClick}
    >
      <span className="tree-row__inner">
        <span className="tree-row__chevron-slot">
          {row.expandable && (
            <span
              className={row.expanded ? "tree-row__chevron tree-row__chevron--open" : "tree-row__chevron"}
              data-testid="tree-row-toggle"
              onClick={onToggleClick}
            >
              <ChevronIcon />
            </span>
          )}
        </span>
        <span className={isFolderKind(row.kind) ? "tree-icon tree-icon--folder" : "tree-icon tree-icon--file"}>
          {isFolderKind(row.kind) ? <FolderIcon /> : <FileIcon />}
          {isLinkKind(row.kind) && <LinkBadgeIcon className="tree-icon__badge" />}
        </span>
        {renaming && onRenameEnd !== undefined ? (
          <InlineNameInput
            initialName={row.name}
            selection={renameSelectionRange(row.name, row.kind)}
            label={`「${row.name}」の新しい名前`}
            onEnd={onRenameEnd}
          />
        ) : (
          <span className="tree-row__name">{row.name}</span>
        )}
        {row.loading && <span className="tree-spinner" data-testid="tree-row-spinner" aria-hidden="true" />}
        {changed && !renaming && (
          <span
            className="tree-row__changed"
            role="img"
            aria-label={RECENTLY_CHANGED_LABEL}
            data-testid="tree-row-changed"
          />
        )}
      </span>
    </div>
  );
});
