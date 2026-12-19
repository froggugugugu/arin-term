// ターミナルの検索の帯(T61a)の入力欄のキー。DOM を使わない純粋な関数。
// Enter で次へ、⇧Enter で前へ、Esc で閉じる。日本語入力の変換中(isComposing、WebKit の keyCode 229)は何もしない。

export type FindBarKeyAction = "next" | "previous" | "close";

/** キーの押し下げのうち、使う部分(KeyboardEvent はこの形を満たす)。 */
export interface FindBarKey {
  readonly key: string;
  readonly shiftKey: boolean;
  readonly isComposing: boolean;
  readonly keyCode: number;
}

const IME_KEY_CODE = 229;

/** 入力欄で押されたキーの動き。入力欄の既定に任せるキーは null。 */
export function findBarKeyAction(event: FindBarKey): FindBarKeyAction | null {
  if (event.isComposing || event.keyCode === IME_KEY_CODE) return null;
  if (event.key === "Enter") return event.shiftKey ? "previous" : "next";
  if (event.key === "Escape") return "close";
  return null;
}

/** 検索の結果(src/terminal/engine.ts の FindResults と同じ形。src/logic は src/terminal を import しない)。 */
export interface FindCount {
  readonly index: number;
  readonly count: number;
}

/**
 * 帯の件数の表示。空の語・結果がまだ無いときは出さない。一致が無ければ「見つかりません」。
 * 数が多すぎて位置を出せない(addon の上限を超えた。index が -1)ときは数だけ。
 */
export function findCountLabel(query: string, results: FindCount | null): string {
  if (query === "" || results === null) return "";
  if (results.count === 0) return "見つかりません";
  if (results.index < 0) return `${results.count} 件以上`;
  return `${results.index + 1} / ${results.count}`;
}
