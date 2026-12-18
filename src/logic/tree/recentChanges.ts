// 最近変わった項目の目印(FR-038、計画 T59b)。DOM も時計も持たない純粋な関数(時刻は引数で受け取る)。
//
// - tree-changed の `paths`(変わった項目)を、消える時刻つきの表に入れる。30 秒たつと消える。同じ項目がまた変わると数え直す
// - 目印を出す行は描くときに決める: 折りたたんだ(か中身を待っている)フォルダの中の項目は、そのフォルダ(見えている一番上の
//   閉じた祖先)に付け替える。フォルダを開けば中の項目自身に付く
// - 表の大きさには上限を設け、超えたら古く入れたものから捨てる(Map の挿入の順)

import type { TreeModel } from "./treeModel";
import { parentPath } from "./treePath";

/** 目印を出しておく時間(FR-038)。 */
export const RECENT_CHANGE_MS = 30_000;

/** 表に持つ項目の上限。 */
export const MAX_RECENT_CHANGES = 2_000;

/** 項目(ルート基準の相対パス) → 目印が消える時刻(ミリ秒)。挿入の順が古い順。 */
export type RecentChanges = ReadonlyMap<string, number>;

const EMPTY: RecentChanges = new Map();

export function createRecentChanges(): RecentChanges {
  return EMPTY;
}

/** 変わった項目を入れる(時刻 `now` から 30 秒)。入れるものが無ければ同じ値を返す。 */
export function addRecentChanges(marks: RecentChanges, paths: readonly string[], now: number): RecentChanges {
  if (paths.length === 0) return marks;
  const next = new Map(marks);
  const expiry = now + RECENT_CHANGE_MS;
  for (const path of paths) {
    if (path === "") continue;
    // 入れ直して挿入の順を新しくする。
    next.delete(path);
    next.set(path, expiry);
  }
  while (next.size > MAX_RECENT_CHANGES) {
    const oldest = next.keys().next().value;
    if (oldest === undefined) break;
    next.delete(oldest);
  }
  return next;
}

/** 時刻 `now` までに消える目印を外す。外すものが無ければ同じ値を返す。 */
export function pruneRecentChanges(marks: RecentChanges, now: number): RecentChanges {
  let next: Map<string, number> | null = null;
  for (const [path, expiry] of marks) {
    if (expiry > now) continue;
    next ??= new Map(marks);
    next.delete(path);
  }
  return next ?? marks;
}

/** 次に目印が消える時刻。表が空なら `null`(タイマーを止める)。 */
export function nextExpiry(marks: RecentChanges): number | null {
  let earliest: number | null = null;
  for (const expiry of marks.values()) {
    if (earliest === null || expiry < earliest) earliest = expiry;
  }
  return earliest;
}

/** 祖先のフォルダ(ルートを除き、上から順)。 */
function ancestorsOf(path: string): string[] {
  const result: string[] = [];
  let parent = parentPath(path);
  while (parent !== null && parent !== "") {
    result.unshift(parent);
    parent = parentPath(parent);
  }
  return result;
}

/**
 * 目印を出す行の集合。項目の祖先のうち、上から見て最初の「閉じている・中身を待っている」フォルダに付け替える。
 * そういう祖先が無ければ項目自身(行が無ければ何も出ない。消えた項目など)。
 */
export function markedRows(marks: RecentChanges, model: TreeModel): ReadonlySet<string> {
  const rows = new Set<string>();
  for (const path of marks.keys()) {
    const hidden = ancestorsOf(path).find((dir) => !model.expanded.has(dir) || !model.listings.has(dir));
    rows.add(hidden ?? path);
  }
  return rows;
}
