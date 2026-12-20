// Finder などアプリの外からファイルを持ってきているあいだの、ツリーの置き先(T60a。ADR-028)。
//
// 位置は uiStore.externalDrag(Rust の external-drag の over で届く。パスは届かない)。位置の下の要素から、ツリーの中の
// ドラッグと同じ決め方で置き先のフォルダを決める(./dropZones.ts の externalDropTargetIn)。動くたびに描き直さないよう、
// ストアを直接購読して、置き先が変わったときだけ状態を変える。ターミナル・ツリーの外では null(強調しない)。

import { type RefObject, useEffect, useState } from "react";

import type { UiStore } from "../../state/uiStore";
import { externalDropTargetIn } from "./dropZones";

/** 強調するフォルダ(ルートは空の文字列)。外からのドラッグがツリーの上に無ければ null。 */
export function useExternalDropTarget(ui: UiStore, treeRef: RefObject<HTMLElement | null>): string | null {
  const [target, setTarget] = useState<string | null>(null);
  useEffect(() => {
    const update = (position: { readonly x: number; readonly y: number } | null) => {
      const tree = treeRef.current;
      setTarget(position === null || tree === null ? null : externalDropTargetIn(position.x, position.y, tree));
    };
    update(ui.getState().externalDrag);
    return ui.subscribe((s, prev) => {
      if (s.externalDrag !== prev.externalDrag) update(s.externalDrag);
    });
  }, [ui, treeRef]);
  return target;
}
