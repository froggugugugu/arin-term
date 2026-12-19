// ファイル名の絞り込み(FR-021、計画 T59c、ADR-024 の §3 #10 の B)。DOM を使わない純粋な関数。
//
// - 対象は見えている行(開いていて読み込み済みのフォルダの中)だけ。閉じたフォルダ・未読込のフォルダの中は探さない
//   (索引を作らない。絞り込み中にフォルダを開けば、その中身も対象になる)
// - 名前の一部に当たる項目と、その祖先のフォルダを元の順のまま残す。祖先の行は元の値のまま(開いた印も同じ)
// - 大文字・小文字を区別しない。NFC と NFD の違いを吸収する(macOS の名前は NFD のことがある)
// - 入力の前後の空白は無視し、空なら絞り込まない(元の並びをそのまま返す)

import type { TreeRow } from "./treeModel";

/** 絞り込みの文字列を比べる形にする(前後の空白を除き、NFC にそろえて小文字に)。空なら絞り込まない。 */
export function normalizeTreeFilter(query: string): string {
  return query.trim().normalize("NFC").toLowerCase();
}

/** 名前が、比べる形にした絞り込みの文字列(`normalizeTreeFilter` の結果)を含むか。 */
export function nameMatchesFilter(name: string, normalizedQuery: string): boolean {
  return name.normalize("NFC").toLowerCase().includes(normalizedQuery);
}

/**
 * 見えている行(`flattenRows` の結果。深さ優先の順)を絞り込む。当たる項目とその祖先だけを残す。
 * 入力が空なら `rows` をそのまま返す。行の数に比例する 1 回の走査で済ませる(10 万行で打鍵のたびに呼ぶ)。
 */
export function filterTreeRows(rows: readonly TreeRow[], query: string): readonly TreeRow[] {
  const normalized = normalizeTreeFilter(query);
  if (normalized === "") return rows;
  const keep = new Uint8Array(rows.length);
  // ancestors[d] は、いま見ている行の深さ d の祖先の番号。
  const ancestors: number[] = [];
  rows.forEach((row, index) => {
    ancestors.length = row.depth;
    if (nameMatchesFilter(row.name, normalized)) {
      keep[index] = 1;
      // 深い祖先から印を付け、既に印のある祖先で止める(その上は印が付いている)。
      for (let d = ancestors.length - 1; d >= 0; d--) {
        const ancestor = ancestors[d] as number;
        if (keep[ancestor] === 1) break;
        keep[ancestor] = 1;
      }
    }
    ancestors.push(index);
  });
  return rows.filter((_, index) => keep[index] === 1);
}
