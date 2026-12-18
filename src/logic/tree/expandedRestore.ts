// ツリーの展開状態の保存と復元(FR-020、計画 T59a)。DOM を使わない純粋な関数。
//
// - 保存するのは「見えている」展開だけ(祖先がすべて開いているフォルダ)。折りたたんだフォルダの下で覚えている展開は
//   起動時に親の中身を読まないと開けないので保存しない(`visibleExpanded`)
// - 起動後に初めてツリーを出すとき、保存値(浅い順)を「開き待ち」にし、親の中身が届くたびに開けるものから開く
//   (`restoreExpanded`)。親の中身にフォルダとして無い(消えた・ファイルになった)ものは黙って外す。
//   親が読み込まれず、読み込み中でも開き待ちでもない(親を開けなかった)ものも外す

import { type TreeModel, expandDir, isLoaded } from "./treeModel";
import { isSameOrDescendant, parentPath } from "./treePath";

/** 展開中で、祖先がすべて開いているフォルダ(浅い順・同じ深さは名前の順。保存する形)。 */
export function visibleExpanded(model: TreeModel): string[] {
  const visible = [...model.expanded].filter((dir) => {
    let parent = parentPath(dir);
    while (parent !== null && parent !== "") {
      if (!model.expanded.has(parent)) return false;
      parent = parentPath(parent);
    }
    return true;
  });
  return visible.sort(byDepthThenName);
}

function depthOf(path: string): number {
  return path.split("/").length;
}

function byDepthThenName(a: string, b: string): number {
  const depth = depthOf(a) - depthOf(b);
  if (depth !== 0) return depth;
  return a < b ? -1 : a > b ? 1 : 0;
}

/** 復元の 1 歩の結果。`load` は中身を求めるフォルダ(呼び出し側が読む)。 */
export interface RestoreStep {
  readonly model: TreeModel;
  /** まだ開けていないフォルダ(親の中身を待っている)。空なら復元は終わり。 */
  readonly pending: ReadonlySet<string>;
  readonly load: readonly string[];
}

/**
 * 開き待ちのフォルダのうち、親の中身が読み込み済みのものを開く(浅い順)。開いて未読込なら `load` に入れる。
 * 親の中身にフォルダとして無いものは外す(子孫の開き待ちも外れる。親が開けないので)。
 */
export function restoreExpanded(model: TreeModel, pending: ReadonlySet<string>): RestoreStep {
  let next = model;
  const waiting = new Set(pending);
  const load: string[] = [];
  for (const dir of [...pending].sort(byDepthThenName)) {
    if (!waiting.has(dir)) continue;
    const parent = parentPath(dir);
    if (parent === null) {
      waiting.delete(dir);
      continue;
    }
    if (!isLoaded(next, parent)) {
      // 親を開いて読み込み中か、親も開き待ちなら待つ。どちらでもなければ開けない。
      const parentWaits = next.loading.has(parent) || waiting.has(parent);
      if (!parentWaits) dropWithDescendants(waiting, dir);
      continue;
    }
    waiting.delete(dir);
    const result = expandDir(next, dir);
    if (!result.model.expanded.has(dir)) {
      // 親の中身にフォルダとして無い(消えた・ファイルになった)。子孫も開けない。
      dropWithDescendants(waiting, dir);
      continue;
    }
    next = result.model;
    if (result.needsLoad) load.push(dir);
  }
  return { model: next, pending: waiting, load };
}

function dropWithDescendants(waiting: Set<string>, dir: string): void {
  for (const path of [...waiting]) if (isSameOrDescendant(path, dir)) waiting.delete(path);
}
