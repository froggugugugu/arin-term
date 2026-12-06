// ドロップ先の判定(FR-016、FR-029、設計書 §5.1 の `resolveDropTarget`、ADR-007 の (b))。DOM を使わない純粋な関数。
//
// 画面(src/ui/tree。計画 T43d)は、離した位置の要素の `data-` 属性からドロップ先(`DropHit`)を作って渡す。
// パスはルート基準の相対パス(区切りは `/`、空の文字列はルート)。

/** ドラッグしている項目。ルートはドラッグできない(FR-035)。 */
export interface DragSource {
  /** 押した行。ルート基準の相対パス(空でない)。 */
  readonly path: string;
  /**
   * いっしょに動かす項目(複数の選択の中の行を押したとき。`dragSources` で作る。`path` を含む)。
   * 無ければ `path` の 1 つだけ。
   */
  readonly paths?: readonly string[];
}

/**
 * 離した位置にあるドロップ先。
 * - `folder`: フォルダの行(【仮定】フォルダへのリンクの行は展開しないので `file` として渡す)
 * - `file`: ファイルの行(その親のフォルダに落とす)
 * - `root`: ツリーのヘッダ(ルート)
 * - `terminal`: ターミナルの置き場所(パスの挿入)
 */
export type DropHit =
  | { readonly kind: "folder"; readonly path: string }
  | { readonly kind: "file"; readonly path: string }
  | { readonly kind: "root" }
  | { readonly kind: "terminal"; readonly terminalId: string };

/**
 * 落としたときの操作。
 * - `move`・`copy`: `sources` を `destination`(フォルダの相対パス)の中へ移す・写す。⌥ を押して離すとコピー
 * - `insert`: `sources` のパスをターミナルへ挿入する
 * - `none`: 何もしない(`no-target`: 落とし先が無い、`self-or-descendant`: 自分自身・子孫、`same-parent`: 同じ親のフォルダ)
 */
export type DropResult =
  | { readonly type: "move"; readonly sources: readonly string[]; readonly destination: string }
  | { readonly type: "copy"; readonly sources: readonly string[]; readonly destination: string }
  | { readonly type: "insert"; readonly sources: readonly string[]; readonly terminalId: string }
  | { readonly type: "none"; readonly reason: "no-target" | "self-or-descendant" | "same-parent" };

function parentOf(path: string): string {
  const slash = path.lastIndexOf("/");
  return slash < 0 ? "" : path.slice(0, slash);
}

/** `path` が `ancestor` 自身かその子孫か(要素ごとに比べる。`src` と `src2` は別)。 */
function isSelfOrDescendant(path: string, ancestor: string): boolean {
  return path === ancestor || path.startsWith(`${ancestor}/`);
}

/**
 * ドラッグで動かす項目を決める。押した行が複数の選択の中にあれば選択のすべて、そうでなければ押した行だけ。
 * 選んだフォルダの中の項目は外す(フォルダごと動くので)。並びは `order`(見えている行の上から順)にそろえる。
 */
export function dragSources(pressed: string, selection: ReadonlySet<string>, order: readonly string[]): string[] {
  if (selection.size < 2 || !selection.has(pressed)) return [pressed];
  const top = [...selection].filter(
    (path) => ![...selection].some((other) => other !== path && isSelfOrDescendant(path, other)),
  );
  const index = new Map(order.map((path, i) => [path, i]));
  return top.sort((a, b) => (index.get(a) ?? order.length) - (index.get(b) ?? order.length));
}

/**
 * ドラッグした項目を `hit` に落としたときの操作を決める。
 * フォルダの行はそのフォルダ、ファイルの行はその親、ヘッダはルート、ターミナルの置き場所は挿入。
 * 自分自身と子孫には落とせない(複数なら、どれか 1 つでも当てはまれば落とせない)。同じ親のフォルダに落としても
 * 何もしない(【仮定】⌥ のコピーでも。複製は M6)。複数のうち、もうそのフォルダにある項目は外して残りを移す。
 */
export function resolveDropTarget(source: DragSource, hit: DropHit | null, altKey: boolean): DropResult {
  const paths = source.paths ?? [source.path];
  if (hit === null) return { type: "none", reason: "no-target" };
  if (hit.kind === "terminal") return { type: "insert", sources: paths, terminalId: hit.terminalId };
  const destination = hit.kind === "folder" ? hit.path : hit.kind === "file" ? parentOf(hit.path) : "";
  if (paths.some((path) => isSelfOrDescendant(destination, path))) return { type: "none", reason: "self-or-descendant" };
  const sources = paths.filter((path) => parentOf(path) !== destination);
  if (sources.length === 0) return { type: "none", reason: "same-parent" };
  return { type: altKey ? "copy" : "move", sources, destination };
}
