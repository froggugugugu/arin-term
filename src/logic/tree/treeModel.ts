// ツリーの表示モデル(設計書 §5.1 の `TreeModel`・`applyDirListing`、計画 T41a)。DOM を使わない純粋な関数。
//
// 1 つのプロジェクトのツリーを表す。読み込み済みのフォルダの中身、展開の集合、選択(複数。⌘クリックと ⇧クリック)を持ち、
// 表示する行の列は `flattenRows` で作る。どの関数も元の値を変えず、新しい値を返す(zustand に載せるため)。
//
// - フォルダは展開したときに初めて読む(FR-013)。展開して未読込なら「読み込みが要る」を返し、
//   呼び出し側(`src/state` の `treeStore`。計画 T43a)が Rust に中身を求め、届いたら `applyDirListing` で当てる
// - 折りたたんでも子の展開と読み込み済みの中身は覚えておき、もう一度開くと戻す
// - 中身の差分の適用で、消えたフォルダ(とフォルダでなくなった項目)の子孫の中身・展開・選択を外す
// - ルート(空の文字列)は常に開いている(【仮定】1)。`expanded` にはルートを入れない

import { isSameOrDescendant, joinPath, parentPath } from "./treePath";
import type { TreeChange, TreeEntry, TreeEntryKind } from "./types";

/** ツリーの表示モデル。 */
export interface TreeModel {
  /** 読み込み済みのフォルダの中身(キーはルート基準の相対パス。ルートは空の文字列)。読み込んだ順に並ぶ。 */
  readonly listings: ReadonlyMap<string, readonly TreeEntry[]>;
  /** 展開しているフォルダ。折りたたまれた祖先の下にあっても覚えておく。 */
  readonly expanded: ReadonlySet<string>;
  /** 中身を求めて、まだ届いていないフォルダ。 */
  readonly loading: ReadonlySet<string>;
  /** 選んでいる項目。空の文字列はルート(ヘッダ。【仮定】1)、`null` は選択なし。 */
  readonly selected: string | null;
  /**
   * 選んでいる行のすべて(複数の選択。`selected` を含む)。`selected` が行のときは必ずそれを含み、
   * ルート・選択なしのときは空。`selected` は最後に触った行(矢印キーとメニューの相手)。
   */
  readonly selection: ReadonlySet<string>;
  /** 範囲の選択(⇧クリック・⇧矢印)の起点。ふつうの選択と ⌘クリックで置き直す。 */
  readonly anchor: string | null;
}

/** 表示する 1 行。 */
export interface TreeRow {
  /** ルート基準の相対パス。 */
  readonly path: string;
  readonly name: string;
  readonly kind: TreeEntryKind;
  /** ルートの直下が 0。 */
  readonly depth: number;
  /** 開閉の印を出すか(フォルダだけ。フォルダへのリンクは展開しない)。 */
  readonly expandable: boolean;
  readonly expanded: boolean;
  /** 開いていて中身を待っている。 */
  readonly loading: boolean;
}

/** 開閉の結果。`needsLoad` が真なら、呼び出し側がそのフォルダの中身を求める。 */
export interface ExpandResult {
  readonly model: TreeModel;
  readonly needsLoad: boolean;
}

/** 作った直後のモデル。ルートの中身を待っている(呼び出し側がルートを読む)。 */
export function createTreeModel(): TreeModel {
  return { listings: new Map(), expanded: new Set(), loading: new Set([""]), ...single(null) };
}

type Selection = Pick<TreeModel, "selected" | "selection" | "anchor">;

const NO_SELECTION: ReadonlySet<string> = new Set();

/** 1 つだけ選んだ状態(空の文字列はルート、`null` は選択なし)。 */
function single(path: string | null): Selection {
  return { selected: path, selection: path === null || path === "" ? NO_SELECTION : new Set([path]), anchor: path };
}

/** 選択の各パスを `map` で置き換える(畳んで隠れた行を、畳んだフォルダにまとめるのに使う)。変わらなければ元のまま。 */
function mapSelection(model: TreeModel, map: (path: string) => string): Selection {
  const selection = new Set([...model.selection].map(map));
  const changed = selection.size !== model.selection.size || [...selection].some((path) => !model.selection.has(path));
  return {
    selected: model.selected === null ? null : map(model.selected),
    selection: changed ? selection : model.selection,
    anchor: model.anchor === null ? null : map(model.anchor),
  };
}

/**
 * 選択から `keep` が偽のパスを外す(消えた項目)。最後に触った行が外れたら、残りの最後の行に移す(残りが無ければ選択なし)。
 * 何も外れなければ元のモデルを返す。
 */
export function pruneSelection(model: TreeModel, keep: (path: string) => boolean): TreeModel {
  const selectedGone = model.selected !== null && model.selected !== "" && !keep(model.selected);
  const anchorGone = model.anchor !== null && model.anchor !== "" && !keep(model.anchor);
  const kept = [...model.selection].filter(keep);
  if (!selectedGone && !anchorGone && kept.length === model.selection.size) return model;
  const selected = selectedGone ? (kept[kept.length - 1] ?? null) : model.selected;
  return {
    ...model,
    selected,
    selection: kept.length === 0 ? NO_SELECTION : new Set(kept),
    anchor: anchorGone ? selected : model.anchor,
  };
}

/** フォルダの中身が読み込み済みか。 */
export function isLoaded(model: TreeModel, dir: string): boolean {
  return model.listings.has(dir);
}

/** 読み込み済みのフォルダの一覧(読み込んだ順)。プロジェクトに戻ったときの読み直しに使う(【仮定】4)。 */
export function loadedDirs(model: TreeModel): string[] {
  return [...model.listings.keys()];
}

/** 親の中身から項目を探す。親が未読込か、見つからなければ `undefined`。 */
function findEntry(model: TreeModel, path: string): TreeEntry | undefined {
  const parent = parentPath(path);
  if (parent === null) {
    return undefined;
  }
  const name = path.slice(parent === "" ? 0 : parent.length + 1);
  return model.listings.get(parent)?.find((entry) => entry.name === name);
}

/** `path` 自身と子孫の中身・展開・読み込み中・選択を外す。 */
function dropSubtree(model: TreeModel, path: string): TreeModel {
  const keep = (key: string): boolean => !isSameOrDescendant(key, path);
  return pruneSelection(
    {
      ...model,
      listings: new Map([...model.listings].filter(([key]) => keep(key))),
      expanded: new Set([...model.expanded].filter(keep)),
      loading: new Set([...model.loading].filter(keep)),
    },
    keep,
  );
}

/** フォルダを開く。未読込で、まだ求めていなければ読み込み中にして `needsLoad: true` を返す。 */
export function expandDir(model: TreeModel, dir: string): ExpandResult {
  if (findEntry(model, dir)?.kind !== "directory") {
    // ルート(常に開いている)、フォルダでない項目、知らない項目
    return { model, needsLoad: false };
  }
  const needsLoad = !model.listings.has(dir) && !model.loading.has(dir);
  return {
    model: {
      ...model,
      expanded: new Set(model.expanded).add(dir),
      loading: needsLoad ? new Set(model.loading).add(dir) : model.loading,
    },
    needsLoad,
  };
}

/**
 * フォルダを閉じる。子の展開と中身は覚えておく。
 * 選んでいた項目が隠れるなら、閉じたフォルダを選ぶ【仮定】(隠れた行を選んだままにしない。複数の選択でも同じ)。
 */
export function collapseDir(model: TreeModel, dir: string): TreeModel {
  if (!model.expanded.has(dir)) {
    return model;
  }
  const expanded = new Set(model.expanded);
  expanded.delete(dir);
  return { ...model, expanded, ...mapSelection(model, (path) => (isSameOrDescendant(path, dir) ? dir : path)) };
}

/** 開閉を切り替える(開閉の印のクリック、フォルダのダブルクリック。【仮定】6)。 */
export function toggleDir(model: TreeModel, dir: string): ExpandResult {
  return model.expanded.has(dir) ? { model: collapseDir(model, dir), needsLoad: false } : expandDir(model, dir);
}

/**
 * すべて折りたたむ。ルートの直下だけが見える。読み込み済みの中身は捨てない(開き直すとすぐ出る)。
 * 選んでいた項目が隠れるなら、それを含むルートの直下の項目を選ぶ。
 */
export function collapseAll(model: TreeModel): TreeModel {
  const top = (path: string): string => {
    const slash = path.indexOf("/");
    return slash >= 0 ? path.slice(0, slash) : path;
  };
  return { ...model, expanded: new Set(), ...mapSelection(model, top) };
}

/** 項目を 1 つだけ選ぶ(ほかの選択は外す)。空の文字列はルート、`null` は選択を外す。 */
export function selectPath(model: TreeModel, path: string | null): TreeModel {
  return { ...model, ...single(path) };
}

/**
 * 行を選択に足す・選択から外す(⌘クリック)。足した行が最後に触った行と範囲の起点になる。
 * 外した行が最後に触った行だったら、残りの最後の行に移す。ルートは複数の選択に入らない(1 つだけ選ぶ)。
 */
export function toggleSelection(model: TreeModel, path: string): TreeModel {
  if (path === "") return selectPath(model, path);
  const selection = new Set(model.selection);
  if (!selection.delete(path)) {
    selection.add(path);
    return { ...model, selected: path, selection, anchor: path };
  }
  if (selection.size === 0) return selectPath(model, null);
  const selected = model.selected === path ? ([...selection].pop() ?? null) : model.selected;
  return { ...model, selected, selection, anchor: selected };
}

/**
 * 範囲の起点から `path` までの、見えている行をすべて選ぶ(⇧クリック・⇧矢印)。起点は動かさない。
 * 起点が無い・見えていない・ルートのときは、`path` を 1 つだけ選ぶ。
 * `rows` は見えている行(既定は `flattenRows`。絞り込み中は絞り込んだ行。T59c)。
 */
export function selectRange(model: TreeModel, path: string, rows: readonly TreeRow[] = flattenRows(model)): TreeModel {
  const anchor = model.anchor !== null && model.anchor !== "" ? model.anchor : model.selected;
  const from = rows.findIndex((row) => row.path === anchor);
  const to = rows.findIndex((row) => row.path === path);
  if (from < 0 || to < 0) return selectPath(model, path);
  const range = rows.slice(Math.min(from, to), Math.max(from, to) + 1).map((row) => row.path);
  return { ...model, selected: path, selection: new Set(range), anchor };
}

/**
 * 届いたフォルダの中身を当てる(読み込みと、変更による読み直しの両方)。
 * 前の中身にあって、新しい中身では消えた(またはフォルダでなくなった)項目の子孫の中身・展開・選択を外す。
 * 残った項目の展開と選択はそのまま。
 * 親が未読込か、親の中身にフォルダとして無いフォルダの結果(求めたあとに消えた)は捨てる。
 */
export function applyDirListing(model: TreeModel, dir: string, entries: readonly TreeEntry[]): TreeModel {
  const loading = new Set(model.loading);
  loading.delete(dir);
  if (dir !== "" && findEntry(model, dir)?.kind !== "directory") {
    return dropSubtree({ ...model, loading }, dir);
  }

  let next: TreeModel = { ...model, loading };
  const previous = model.listings.get(dir) ?? [];
  const kinds = new Map(entries.map((entry) => [entry.name, entry.kind]));
  for (const entry of previous) {
    const kind = kinds.get(entry.name);
    if (kind === undefined || (entry.kind === "directory" && kind !== "directory")) {
      next = dropSubtree(next, joinPath(dir, entry.name));
    }
  }
  return { ...next, listings: new Map(next.listings).set(dir, entries) };
}

/**
 * フォルダを忘れる(中身を求めたら見つからない・フォルダでないと返ったとき)。
 * そのフォルダ自身と子孫の中身・展開・選択を外す。ルートを忘れると、ルートの読み込みを待つ状態に戻る。
 */
export function forgetDir(model: TreeModel, dir: string): TreeModel {
  const dropped = dropSubtree(model, dir);
  return dir === "" ? { ...dropped, loading: new Set([""]) } : dropped;
}

/**
 * 表示する行の列。開いていて読み込み済みのフォルダだけをたどる(深さ優先、中身の順のまま)。
 * 行の数は見えている行の数だけになる。描くのは仮想スクロールの窓の中だけ(`virtualWindow`)。
 */
export function flattenRows(model: TreeModel): TreeRow[] {
  const rows: TreeRow[] = [];
  const visit = (dir: string, depth: number): void => {
    for (const entry of model.listings.get(dir) ?? []) {
      const path = joinPath(dir, entry.name);
      const expandable = entry.kind === "directory";
      const expanded = expandable && model.expanded.has(path);
      rows.push({
        path,
        name: entry.name,
        kind: entry.kind,
        depth,
        expandable,
        expanded,
        loading: expanded && model.loading.has(path),
      });
      if (expanded) {
        visit(path, depth + 1);
      }
    }
  };
  visit("", 0);
  return rows;
}

/**
 * 届いた変更から、読み直すフォルダを選ぶ(設計書 §7.1「外部でのファイル変更」)。
 * 読み込み済みのフォルダだけを、重なりを除いて届いた順に返す。未読込のフォルダの変更は無視する
 * (折りたたまれた祖先の目印は M6)。「全部読み直し」の印なら読み込み済みのフォルダをすべて返す。
 * 返した一覧は `UpdateGate` に渡し、保留が無ければ読み直す。
 */
export function dirsToReload(model: TreeModel, change: TreeChange): string[] {
  if (change.fullReload) {
    return loadedDirs(model);
  }
  return [...new Set(change.dirs)].filter((dir) => model.listings.has(dir));
}
