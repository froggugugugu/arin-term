// 並べ替えのドラッグ(プロジェクトのカードとタブ表示のタブ。ADR-019)。
//
// ツリーのドラッグ(src/ui/tree/useTreeDrag.ts、ADR-007 の (b))と同じく、HTML 標準のドラッグ&ドロップは使わず pointer の
// イベントで作る。並べ替えの規則(落とす位置・印の場所)は src/logic/dnd/reorder.ts。
//
// - 項目の要素に data-reorder-group(並べ替えの組。同じ組の中だけで動く)と data-reorder-id を付け、並びの要素の
//   pointerdown にこの onPointerDown を渡す。data-reorder-ignore の中(閉じるボタンなど)からは始めない
// - 左ボタンだけ。⌃ 付きのクリック(右クリックのメニュー)では始めない。しきい値(4px)を超えるまではクリックのまま
// - ドラッグ中は、掴んだ項目を浮かせてポインタに付けて並びの向きにだけ動かし(data-reorder-dragging)、落とす位置に
//   隙間が空くようにあいだの項目を掴んだ項目の大きさぶんずらす(data-reorder-shift。macOS のタブ・一覧と同じ)。
//   落とす位置は、ドラッグを始めたときの各項目の中心(並びのスクロールの量を足し引きする)で決める(ずらした位置では決めない)
// - 離したら、位置が変わるときだけ onReorder(組, ID, 動かしたあとの位置)を呼ぶ。結果は写しの並びで届く。
//   ドラッグのあいだに写しで組の並びが変わっていたら(タブを閉じた・開いたなど)、何もしない
// - 後片付けは 1 つの経路(離した・Esc・pointercancel・捕捉を失った・ウィンドウのフォーカスを失った・画面が隠れた・
//   ボタンを離したのに up が届かなかった・部品が外れた)。ドラッグのあとに届く click は 1 回だけ捨てる(タブやカードを選ばない)
// - outside を渡すと、並びの外の落とし先にも落とせる(プロジェクトのカードをターミナルへ。ADR-023)。ポインタが落とし先の
//   上にあるあいだは、並べ替えをやめて掴んだ項目を元の場所に戻し(data-reorder-outside)、落とし先を強調する
//   (data-drop-active。ツリーのドラッグと同じ印)。そこで離すと onReorder は呼ばず outside.onDrop を呼ぶ。
//   落とし先から出れば並べ替えに戻る。項目が 1 つだけの並びでも掴める

import "./ReorderDrag.css";

import { type PointerEvent as ReactPointerEvent, useCallback, useEffect, useRef } from "react";

import { DRAG_THRESHOLD_PX } from "../../logic/dnd/dragMachine";
import { reorderIndex, sameOrder, shiftOf } from "../../logic/dnd/reorder";

/** 並びの外の落とし先(ADR-023)。 */
export interface ReorderOutsideDrop {
  /** 画面の位置 (x, y) にある落とし先の要素。掴んだ項目 id を落とせなければ null。 */
  zoneAt: (x: number, y: number, id: string) => HTMLElement | null;
  /** 落とし先に入った(掴んだ項目の ID)・出た(null)。写しを出す・消すのに使う。 */
  onChange: (id: string | null) => void;
  /** 落とし先の上でポインタが動いた(入ったときも呼ぶ。onChange より先)。 */
  onMove: (x: number, y: number) => void;
  /** 落とし先 zone の上で離した。 */
  onDrop: (id: string, zone: HTMLElement) => void;
}

export interface ReorderDragOptions {
  /** 並びの向き(縦の一覧は y、横のタブは x)。 */
  axis: "x" | "y";
  /** 位置が変わるように離した。toIndex は組の中で動かしたあとの位置。 */
  onReorder: (group: string, id: string, toIndex: number) => void;
  /** 並びの外の落とし先。無ければ並べ替えだけ。 */
  outside?: ReorderOutsideDrop;
}

/** ドラッグ中に html 要素に付ける印(カーソルを矢印に固定し、文字の選択を止める。ReorderDrag.css)。 */
const DRAGGING_CLASS = "is-reorder-dragging";

export function useReorderDrag({ axis, onReorder, outside }: ReorderDragOptions) {
  const onReorderRef = useRef(onReorder);
  onReorderRef.current = onReorder;
  const outsideRef = useRef(outside);
  outsideRef.current = outside;
  const cancelRef = useRef<(() => void) | null>(null);

  // 部品が外れたら取り消す。
  useEffect(() => () => cancelRef.current?.(), []);

  return useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      if (event.button !== 0 || event.ctrlKey || !event.isPrimary || cancelRef.current !== null) return;
      const target = event.target as Element;
      if (target.closest("[data-reorder-ignore]") !== null) return;
      const container = event.currentTarget;
      const item = target.closest<HTMLElement>("[data-reorder-id]");
      if (item === null || !container.contains(item)) return;
      const group = item.dataset.reorderGroup ?? "";
      const id = item.dataset.reorderId ?? "";
      /** いまの組の項目(並びの順)。 */
      const groupMembers = () =>
        [...container.querySelectorAll<HTMLElement>("[data-reorder-id]")].filter(
          (el) => el.dataset.reorderGroup === group,
        );
      const members = groupMembers();
      const ids = members.map((el) => el.dataset.reorderId ?? "");
      const from = ids.indexOf(id);
      // 項目が 1 つだけなら並べ替えるものが無い。外の落とし先があるときは掴める。
      if (from < 0 || (members.length < 2 && outsideRef.current === undefined)) return;

      const pointerId = event.pointerId;
      const coord = (e: { clientX: number; clientY: number }) => (axis === "x" ? e.clientX : e.clientY);
      const origin = { x: event.clientX, y: event.clientY };
      let dragging = false;
      let captured = false;
      let to = from;
      /** ポインタの下にある、並びの外の落とし先(強調している要素)。 */
      let zone: HTMLElement | null = null;
      /** ドラッグを始めたときの各項目の中心と、掴んだ項目の大きさ(並びの向き)。 */
      let startCenters: number[] = [];
      let size = 0;
      const scroll = () => (axis === "x" ? container.scrollLeft : container.scrollTop);
      let startScroll = 0;

      const measure = () => {
        startScroll = scroll();
        startCenters = members.map((el) => {
          const rect = el.getBoundingClientRect();
          return axis === "x" ? rect.left + rect.width / 2 : rect.top + rect.height / 2;
        });
        const rect = item.getBoundingClientRect();
        size = axis === "x" ? rect.width : rect.height;
      };

      const translate = (offset: number) =>
        axis === "x" ? `translate3d(${offset}px, 0, 0)` : `translate3d(0, ${offset}px, 0)`;

      /** あいだの項目をずらして、落とす位置に隙間を空ける。 */
      const shift = () => {
        members.forEach((el, index) => {
          if (el === item) return;
          const direction = shiftOf(index, from, to);
          if (direction === 0) {
            el.removeAttribute("data-reorder-shift");
            el.style.removeProperty("transform");
          } else {
            el.setAttribute("data-reorder-shift", String(direction));
            el.style.transform = translate(direction * size);
          }
        });
      };

      /** 並びの外の落とし先を替える(入る・出る・別の落とし先へ移る)。 */
      const setZone = (next: HTMLElement | null, x: number, y: number) => {
        if (next === zone) return;
        zone?.removeAttribute("data-drop-active");
        next?.setAttribute("data-drop-active", "true");
        const entered = zone === null;
        zone = next;
        if (next === null) {
          item.removeAttribute("data-reorder-outside");
          outsideRef.current?.onChange(null);
        } else if (entered) {
          // 並べ替えをやめて、掴んだ項目とあいだの項目を元の場所に戻す。
          to = from;
          container.setAttribute("data-reorder-to", String(to));
          shift();
          item.setAttribute("data-reorder-outside", "true");
          item.style.removeProperty("transform");
          outsideRef.current?.onMove(x, y);
          outsideRef.current?.onChange(id);
        }
      };

      const stop = (swallow: "now" | "after-release" | "keep") => {
        window.removeEventListener("pointermove", onMove, true);
        window.removeEventListener("pointerup", onUp, true);
        window.removeEventListener("pointercancel", onCancelEvent, true);
        window.removeEventListener("keydown", onKeyDown, true);
        window.removeEventListener("blur", onCancelEvent);
        window.removeEventListener("selectstart", onSelectStart, true);
        document.removeEventListener("visibilitychange", onVisibility);
        container.removeEventListener("lostpointercapture", onLostCapture);
        if (captured && container.hasPointerCapture(pointerId)) container.releasePointerCapture(pointerId);
        cancelRef.current = null;
        if (!dragging) return;
        dragging = false;
        setZone(null, 0, 0);
        // 先に印を外して戻りの動きを止めてから、ずらしを消す(離した位置から元の位置へ流れて見えないように)。
        document.documentElement.classList.remove(DRAGGING_CLASS);
        container.removeAttribute("data-reorder-to");
        for (const el of members) {
          el.removeAttribute("data-reorder-shift");
          el.removeAttribute("data-reorder-dragging");
          el.style.removeProperty("transform");
        }
        if (swallow === "now") swallowNextClick();
        else if (swallow === "after-release") swallowClickAfterRelease();
      };

      const cancel = () => stop("after-release");

      const onMove = (e: PointerEvent) => {
        if (e.pointerId !== pointerId) return;
        if ((e.buttons & 1) === 0) {
          cancel();
          return;
        }
        if (!dragging) {
          if (Math.hypot(e.clientX - origin.x, e.clientY - origin.y) <= DRAG_THRESHOLD_PX) return;
          dragging = true;
          try {
            container.setPointerCapture(pointerId);
            captured = true;
          } catch {
            // 捕捉できなくても window で受けている。
          }
          measure();
          document.documentElement.classList.add(DRAGGING_CLASS);
          window.getSelection()?.removeAllRanges();
          item.setAttribute("data-reorder-dragging", "true");
        }
        setZone(outsideRef.current?.zoneAt(e.clientX, e.clientY, id) ?? null, e.clientX, e.clientY);
        if (zone !== null) {
          outsideRef.current?.onMove(e.clientX, e.clientY);
          return;
        }
        const delta = coord(e) - (axis === "x" ? origin.x : origin.y);
        item.style.transform = translate(delta);
        // 並びがスクロールしたら、そのぶん中心も動いている。
        const scrolled = scroll() - startScroll;
        const next = reorderIndex(
          startCenters.map((c) => c - scrolled),
          from,
          coord(e),
        );
        if (next !== to || !container.hasAttribute("data-reorder-to")) {
          to = next;
          container.setAttribute("data-reorder-to", String(to));
          shift();
        }
      };

      const onUp = (e: PointerEvent) => {
        if (e.pointerId !== pointerId) return;
        if (!dragging) {
          stop("keep");
          return;
        }
        // 並びの外の落とし先の上で離した(離した位置で決め直す)。並べ替えはしない。
        const dropZone = outsideRef.current?.zoneAt(e.clientX, e.clientY, id) ?? null;
        if (dropZone !== null) {
          stop("now");
          outsideRef.current?.onDrop(id, dropZone);
          return;
        }
        // 落とし先の上から、移動のイベントなしに外で離した。並べ替えにもしない。
        if (zone !== null) {
          stop("now");
          return;
        }
        // ドラッグのあいだに写しで並びが変わっていたら、掴んだときの並びで数えた位置は使えないので動かさない。
        const unchanged = sameOrder(
          ids,
          groupMembers().map((el) => el.dataset.reorderId ?? ""),
        );
        const moved = to !== from && unchanged;
        const toIndex = to;
        stop("now");
        if (moved) onReorderRef.current(group, id, toIndex);
      };

      const onCancelEvent = () => cancel();
      const onLostCapture = () => {
        if (dragging) cancel();
      };
      const onVisibility = () => {
        if (document.visibilityState === "hidden") cancel();
      };
      const onSelectStart = (e: Event) => {
        if (dragging) e.preventDefault();
      };
      const onKeyDown = (e: KeyboardEvent) => {
        if (e.key !== "Escape" || !dragging) return;
        e.preventDefault();
        e.stopPropagation();
        cancel();
      };

      window.addEventListener("pointermove", onMove, true);
      window.addEventListener("pointerup", onUp, true);
      window.addEventListener("pointercancel", onCancelEvent, true);
      window.addEventListener("keydown", onKeyDown, true);
      window.addEventListener("blur", onCancelEvent);
      window.addEventListener("selectstart", onSelectStart, true);
      document.addEventListener("visibilitychange", onVisibility);
      container.addEventListener("lostpointercapture", onLostCapture);
      cancelRef.current = cancel;
    },
    [axis],
  );
}

/** ドラッグを終えた直後に届く click を 1 回だけ捨てる(同じ処理の中で届かなければ捨てる口を外す)。 */
function swallowNextClick(): void {
  const swallow = (event: MouseEvent) => {
    event.stopPropagation();
    event.preventDefault();
    window.removeEventListener("click", swallow, true);
  };
  window.addEventListener("click", swallow, true);
  setTimeout(() => window.removeEventListener("click", swallow, true), 0);
}

/** 取り消したあと、ボタンを離したときの click を 1 回だけ捨てる(離す前に次の押下が来たら何もしない)。 */
function swallowClickAfterRelease(): void {
  const cleanup = () => {
    window.removeEventListener("pointerup", onUp, true);
    window.removeEventListener("pointerdown", cleanup, true);
  };
  const onUp = () => {
    cleanup();
    swallowNextClick();
  };
  window.addEventListener("pointerup", onUp, true);
  window.addEventListener("pointerdown", cleanup, true);
}
