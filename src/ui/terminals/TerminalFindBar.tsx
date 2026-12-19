import { type ChangeEvent, type KeyboardEvent, useEffect, useRef, useState } from "react";

import { type FindCount, findBarKeyAction, findCountLabel } from "../../logic/terminal/findBarKeys";
import type { TerminalId } from "../../terminal/engine";
import type { TerminalManager } from "../../terminal/TerminalManager";
import { ChevronDownIcon, ChevronUpIcon, CloseIcon, SearchIcon } from "../tree/icons";

interface TerminalFindBarProps {
  manager: TerminalManager;
  terminalId: TerminalId;
  /** 変わるたびに入力欄へフォーカスを移して全体を選ぶ(帯を開いたまま、もう一度検索のキーを押したとき)。 */
  focusToken: number;
  /** 閉じる(強調を消したあと。呼び出し側がターミナルへフォーカスを戻す)。 */
  onClose: () => void;
}

/**
 * ターミナルのスクロールバックの検索の帯(T61a。FR-047)。ターミナルの右上に小さく出す(macOS の検索欄にならい、
 * 細い枠の入力欄と、前へ・次へ・閉じるの小さなボタンだけ)。打つたびに次の一致を探し(今の一致を広げる)、
 * Enter で次へ、⇧Enter で前へ、Esc で閉じる。日本語入力の変換中の Enter では動かさない。
 * 探すのは TerminalManager を通す(src/ui は src/terminal/xterm を import しない)。
 */
export function TerminalFindBar({ manager, terminalId, focusToken, onClose }: TerminalFindBarProps) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<FindCount | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => manager.onFindResults(terminalId, setResults), [manager, terminalId]);

  // 帯が消えるとき(閉じるほか、開いたままタブを替えた・タイルを離れたなど)は、閉じるのと同じく強調を消す。
  // 消さないと、ターミナルに戻ったときに帯の無いまま強調だけが残る。
  useEffect(() => () => manager.clearFind(terminalId), [manager, terminalId]);

  // 開いたとき・もう一度検索のキーを押したときに、入力欄へ移って全体を選ぶ。
  // biome-ignore lint/correctness/useExhaustiveDependencies: focusToken が変わるたびに選び直すための依存
  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [focusToken]);

  const search = (direction: "next" | "previous", text: string, incremental = false) => {
    if (text === "") {
      manager.clearFind(terminalId);
      setResults(null);
      return;
    }
    const found =
      direction === "next"
        ? manager.findNext(terminalId, text, { incremental })
        : manager.findPrevious(terminalId, text);
    // 一致が無いときに addon が結果を知らせないことがあるので、ここでも 0 件にする
    if (!found) setResults({ index: -1, count: 0 });
  };

  const close = () => {
    manager.clearFind(terminalId);
    onClose();
  };

  const onChange = (event: ChangeEvent<HTMLInputElement>) => {
    const next = event.target.value;
    setQuery(next);
    search("next", next, true);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    const action = findBarKeyAction({
      key: event.key,
      shiftKey: event.shiftKey,
      isComposing: event.nativeEvent.isComposing,
      keyCode: event.nativeEvent.keyCode,
    });
    if (action === null) return;
    event.preventDefault();
    event.stopPropagation();
    if (action === "close") close();
    else search(action, query);
  };

  const label = findCountLabel(query, results);
  return (
    <div role="search" className="terminal-find" data-testid="terminal-find" aria-label="ターミナルの中を検索">
      <div className="terminal-find__field">
        <SearchIcon className="terminal-find__icon" />
        <input
          ref={inputRef}
          type="text"
          className="terminal-find__input"
          data-testid="terminal-find-input"
          aria-label="検索する語"
          placeholder="検索"
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          value={query}
          onChange={onChange}
          onKeyDown={onKeyDown}
        />
        <span className="terminal-find__count" data-testid="terminal-find-count" aria-live="polite">
          {label}
        </span>
      </div>
      <button
        type="button"
        className="icon-button terminal-find__button"
        data-testid="terminal-find-previous"
        aria-label="前を検索"
        title="前を検索(⇧↩)"
        disabled={query === ""}
        onClick={() => search("previous", query)}
      >
        <ChevronUpIcon />
      </button>
      <button
        type="button"
        className="icon-button terminal-find__button"
        data-testid="terminal-find-next"
        aria-label="次を検索"
        title="次を検索(↩)"
        disabled={query === ""}
        onClick={() => search("next", query)}
      >
        <ChevronDownIcon />
      </button>
      <button
        type="button"
        className="icon-button terminal-find__button"
        data-testid="terminal-find-close"
        aria-label="検索を閉じる"
        title="閉じる(esc)"
        onClick={close}
      >
        <CloseIcon />
      </button>
    </div>
  );
}
