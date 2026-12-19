import { type KeyboardEvent, useEffect, useId, useState } from "react";

interface FontFamilyFieldProps {
  /** 写しのフォントの名前(null は既定)。 */
  value: string | null;
  /** 確定した文字列を送る。検査を通らなければ理由の文で解決する(通れば null)。 */
  onCommit: (family: string) => Promise<string | null>;
}

/**
 * 設定画面のフォントの種類の入力欄(T56a。ADR-027 の 3)。打鍵ごとには送らず、Return とフォーカスが外れたときに確定する
 * (日本語入力の変換中の Return では確定しない。isComposing と keyCode 229)。空にして確定すると既定に戻る。
 * 写しの値が変わったら(既定に戻す・設定の反映)入力欄も合わせる。理由の文(検査を通らなかった)は入力欄の下に出す。
 * Return は設定画面の「完了」に回さない(入力欄の確定だけ)。
 */
export function FontFamilyField({ value, onCommit }: FontFamilyFieldProps) {
  const labelId = useId();
  const hintId = useId();
  const [draft, setDraft] = useState(value ?? "");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setDraft(value ?? "");
    setError(null);
  }, [value]);

  const commit = async () => {
    if (draft.trim() === (value ?? "")) {
      setError(null);
      return;
    }
    setError(await onCommit(draft));
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter") return;
    // 設定画面の Return(完了)にしない
    event.stopPropagation();
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    void commit();
  };

  return (
    <div className="settings-row" data-testid="font-family-row">
      <div className="settings-row__text">
        <span id={labelId} className="settings-row__label">
          フォント
        </span>
        <span
          id={hintId}
          className={error === null ? "settings-row__hint" : "settings-row__hint settings-row__hint--error"}
          data-testid="font-family-hint"
          role="status"
        >
          {error ?? "ターミナルとエディタ。無い名前は既定"}
        </span>
      </div>
      <input
        type="text"
        className="settings-text-field"
        data-testid="font-family-input"
        aria-labelledby={labelId}
        aria-describedby={hintId}
        aria-invalid={error !== null}
        placeholder="既定(等幅)"
        spellCheck={false}
        autoCorrect="off"
        autoCapitalize="off"
        autoComplete="off"
        maxLength={200}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={onKeyDown}
        onBlur={() => void commit()}
      />
    </div>
  );
}
