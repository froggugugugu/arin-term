import { type ChangeEvent, type KeyboardEvent, useEffect, useRef, useState } from "react";

import { ClearFieldIcon, FilterIcon } from "./icons";

/** 打鍵をまとめて絞り込みを当てるまで待つ時間(最後の打鍵から)。10 万行のフォルダで打鍵のたびに走らせないため。 */
export const TREE_FILTER_DELAY_MS = 120;

interface TreeFilterFieldProps {
  /** 入力欄を出したときの絞り込みの文字列(プロジェクトを替えたら key で作り直す)。 */
  initialQuery: string;
  /** 絞り込みを当てる(打鍵はまとめて、消す・Esc・Return はすぐに)。 */
  onQuery: (query: string) => void;
  /** Return で、絞り込んだツリーへフォーカスを移す。 */
  onSubmit: () => void;
}

/**
 * ファイル名の絞り込みの入力欄(FR-021、計画 T59c。Presentational)。Xcode のナビゲータの下端の絞り込み欄にならい、
 * 小さく控えめにする(細い枠、左に絞り込みの印、入力があるときだけ右に消すボタン)。専用のキーは付けない(【要確認】6 の A)。
 * Tab で届く。打鍵は TREE_FILTER_DELAY_MS まとめてから当てる。Esc は入力を消す(空なら何もしない)。Return はツリーへ移る。
 * 対象は開いているフォルダの中だけなので、そのことを入力欄の空の表示と説明(title)で示す。
 */
export function TreeFilterField({ initialQuery, onQuery, onSubmit }: TreeFilterFieldProps) {
  const [text, setText] = useState(initialQuery);
  const inputRef = useRef<HTMLInputElement>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onQueryRef = useRef(onQuery);
  onQueryRef.current = onQuery;

  const cancelPending = () => {
    if (timerRef.current !== null) clearTimeout(timerRef.current);
    timerRef.current = null;
  };
  const commitNow = (query: string) => {
    cancelPending();
    onQueryRef.current(query);
  };
  // 外れたら(プロジェクトの切替など)、まとめ待ちの絞り込みを捨てる(切り替えた先のツリーに当てないため)。
  // 後片付けで読む timerRef は最新のタイマーを指してほしいので、ここで写し取らない(要素の ref ではない)。
  useEffect(
    () => () => {
      if (timerRef.current !== null) clearTimeout(timerRef.current);
    },
    [],
  );

  const onChange = (event: ChangeEvent<HTMLInputElement>) => {
    const next = event.target.value;
    setText(next);
    // 空に戻したときはすぐ元の表示にする。
    if (next.trim() === "") {
      commitNow(next);
      return;
    }
    cancelPending();
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      onQueryRef.current(next);
    }, TREE_FILTER_DELAY_MS);
  };
  const clear = () => {
    setText("");
    commitNow("");
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape" && text !== "") {
      event.preventDefault();
      event.stopPropagation();
      clear();
    } else if (event.key === "Enter") {
      event.preventDefault();
      commitNow(text);
      onSubmit();
    }
  };

  return (
    <div className="tree-filter" data-testid="tree-filter">
      <FilterIcon className="tree-filter__icon" />
      <input
        ref={inputRef}
        type="text"
        className="tree-filter__input"
        data-testid="tree-filter-input"
        aria-label="ファイル名で絞り込む"
        placeholder="開いたフォルダ内を絞り込み"
        title="開いているフォルダの中の項目を名前で絞り込みます(閉じたフォルダ・まだ開いていないフォルダの中は探しません)"
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
        value={text}
        onChange={onChange}
        onKeyDown={onKeyDown}
      />
      {text !== "" && (
        <button
          type="button"
          className="tree-filter__clear"
          data-testid="tree-filter-clear"
          aria-label="絞り込みを消す"
          title="絞り込みを消す"
          tabIndex={-1}
          onClick={() => {
            clear();
            inputRef.current?.focus();
          }}
        >
          <ClearFieldIcon />
        </button>
      )}
    </div>
  );
}
