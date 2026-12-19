import "./SettingsDialog.css";

import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import { useStore } from "zustand";

import { findBinding } from "../../logic/keys/shortcutTable";
import type { Actions } from "../../state/actions";
import type { AppStore } from "../../state/appStore";
import type { EditorController } from "../../state/editorController";
import type { UiStore } from "../../state/uiStore";
import { type SegmentedOption, SegmentedRadio } from "../design/SegmentedRadio";
import type { Snapshot } from "../snapshotTypes";
import { FontFamilyField } from "./FontFamilyField";
import { type StepperUnit, ValueStepper } from "./ValueStepper";

interface SettingsDialogProps {
  store: AppStore;
  /** 開閉(settingsOpen)とショートカットの表(⌘W のキーを引く)。 */
  ui: UiStore;
  actions: Pick<Actions, "stepFontSize" | "stepTranslucency" | "setTheme" | "setTerminalColorScheme" | "setTerminalFontFamily" | "resetAppearance" | "openSettingsFile" | "setCheckUpdates" | "setMiddleClickPaste" | "setNotifications">;
  /** Vim のキー操作の切替(M4.8。ADR-015 の 6)。 */
  editor: Pick<EditorController, "setVim">;
}

/** 文字の大きさと透過の単位。 */
const POINTS: StepperUnit = { suffix: " pt", spoken: "ポイント" };
const PERCENT: StepperUnit = { suffix: "%", spoken: "パーセント" };

/** テーマの選び方(ADR-016。並びは macOS の設定の「外観」にならう)。 */
const THEME_OPTIONS: readonly SegmentedOption<Snapshot["theme"]>[] = [
  { value: "system", label: "システム" },
  { value: "light", label: "ライト" },
  { value: "dark", label: "ダーク" },
];

/** ターミナルの配色の選び方(T56b。ADR-027 の 2)。 */
const TERMINAL_COLOR_SCHEME_OPTIONS: readonly SegmentedOption<Snapshot["terminalColorScheme"]>[] = [
  { value: "follow-theme", label: "テーマに合わせる" },
  { value: "always-dark", label: "いつもダーク" },
];

/** Tab で回る要素(▲▼ のボタンは tabindex="-1" なので入らない。無効のボタンも入らない)。 */
const FOCUSABLE =
  "button:not([disabled]):not([tabindex='-1']), input:not([disabled]):not([tabindex='-1']), [tabindex]:not([tabindex='-1'])";

/** ⌘W を受けたかを見る受け口(メニューの項目の行。キーの文字列は表から引く)。 */
const MENU_RECEIVERS = ["menu-item"] as const;

/**
 * 設定画面(M4.6。ADR-013 の 5)。⌘, とメニューの「設定…」で開く画面内のシート。uiStore の settingsOpen が真のあいだだけ描く。
 * 文字の大きさ(ターミナル・画面)と透過(ウィンドウ・ターミナルの背景。M4.7。ADR-014 の 3)のステッパーと、
 * 「設定ファイルを開く…」、「既定に戻す」(4 つの値をすべて戻す。すべて既定なら無効)・「完了」を持つ。値は写しから読み、
 * 押すたびにすぐ反映する(「適用」は無い)。背景は暗くしない(変えた大きさを後ろで見ながら選べる。【要確認】4)。
 * 開くとターミナルのステッパーにフォーカスし、Tab・Shift+Tab は中を回る。Esc・Return(ボタン以外の上)・「完了」・
 * ⌘W(表の terminal.close-tab のキー。画面の keydown は取り消す)で閉じ、開く前のフォーカスへ戻す。
 * M4.8: 「エディタ」の組に「Vim のキー操作」の切替(role="switch")。押すと set_editor_vim を送り、写しの editor.vim で表示が替わる。
 * 「外観」の組(ADR-016。M4.7 の「透過」の組にテーマを足して名前を替えた): テーマを「システム・ライト・ダーク」から選ぶ。押すと set_theme を送り、写しの theme で表示が替わる
 * (色を替えるのは Rust。アプリの外観が替わり、画面の prefers-color-scheme が追従する)。「既定に戻す」はテーマを戻さない。
 * 「文字の大きさ」の組の「フォント」(T56a。ADR-027 の 3): 名前の入力欄(FontFamilyField)。Return とフォーカスが外れたときに
 * set_terminal_font_family を送る。「既定に戻す」の対象に入る(名前が既定でなければ有効)。
 * 「ターミナルの配色」(T56b。ADR-027 の 2): 「テーマに合わせる・いつもダーク」から選ぶ。押すと set_terminal_color_scheme を送り、
 * 写しの terminalColorScheme で表示が替わる。「既定に戻す」は配色を戻さない(テーマと同じ扱い)。
 * 「既定に戻す」は Vim を戻さない(見た目ではなく操作の選択なので。ADR-015 の 6)。ターミナルの文字の大きさの行は
 * エディタの本文にも効くので「ターミナルとエディタ」と呼ぶ(ADR-015 の 7)。
 */
export function SettingsDialog({ store, ui, actions, editor }: SettingsDialogProps) {
  const open = useStore(ui, (s) => s.settingsOpen);
  const fontSizes = useStore(store, (s) => s.snapshot?.fontSizes ?? null);
  const translucency = useStore(store, (s) => s.snapshot?.translucency ?? null);
  const vim = useStore(store, (s) => s.snapshot?.editor.vim ?? false);
  const theme = useStore(store, (s) => s.snapshot?.theme ?? "system");
  const terminalColorScheme = useStore(store, (s) => s.snapshot?.terminalColorScheme ?? "follow-theme");
  const fontFamily = useStore(store, (s) => s.snapshot?.terminalFontFamily ?? null);
  const checkUpdates = useStore(store, (s) => s.snapshot?.checkUpdates ?? false);
  const middleClickPaste = useStore(store, (s) => s.snapshot?.middleClickPaste ?? true);
  const notifications = useStore(store, (s) => s.snapshot?.notifications ?? false);
  const notificationsNotice = useStore(store, (s) => s.snapshot?.notificationsNotice ?? null);
  if (!open || fontSizes === null || translucency === null) return null;
  return (
    <SettingsSheet
      fontSizes={fontSizes}
      translucency={translucency}
      vim={vim}
      theme={theme}
      terminalColorScheme={terminalColorScheme}
      fontFamily={fontFamily}
      checkUpdates={checkUpdates}
      middleClickPaste={middleClickPaste}
      notifications={notifications}
      notificationsNotice={notificationsNotice}
      ui={ui}
      actions={actions}
      editor={editor}
    />
  );
}

interface SettingsSheetProps {
  fontSizes: Snapshot["fontSizes"];
  translucency: Snapshot["translucency"];
  vim: boolean;
  theme: Snapshot["theme"];
  terminalColorScheme: Snapshot["terminalColorScheme"];
  /** フォントの種類(null は既定。T56a)。 */
  fontFamily: string | null;
  checkUpdates: boolean;
  middleClickPaste: boolean;
  notifications: boolean;
  /** Rust が通知を OFF に戻した理由(許可が取れなかった・OS の設定で取り消されていた。ADR-026)。 */
  notificationsNotice: string | null;
  ui: UiStore;
  actions: SettingsDialogProps["actions"];
  editor: SettingsDialogProps["editor"];
}

/** 写しの値が既定か。 */
const isDefault = (entry: { value: number; defaultValue: number }) => entry.value === entry.defaultValue;

function SettingsSheet({
  fontSizes,
  translucency,
  vim,
  theme,
  terminalColorScheme,
  fontFamily,
  checkUpdates,
  middleClickPaste,
  notifications,
  notificationsNotice,
  ui,
  actions,
  editor,
}: SettingsSheetProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const doneRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const fontGroupId = useId();
  const appearanceGroupId = useId();
  const shortcutGroupId = useId();
  const editorGroupId = useId();
  const terminalGroupId = useId();
  const middleClickLabelId = useId();
  const middleClickHintId = useId();
  const notificationsLabelId = useId();
  const notificationsHintId = useId();
  /** 通知を ON にしようとして許可が取れなかった理由(T57f)。切り替え直すと消える。 */
  const [notificationsError, setNotificationsError] = useState<string | null>(null);
  /** 許可の答えを待っているあいだ(押し直せない)。 */
  const [notificationsPending, setNotificationsPending] = useState(false);
  const toggleNotifications = async () => {
    if (notificationsPending) return;
    setNotificationsPending(true);
    setNotificationsError(null);
    const reason = await actions.setNotifications(!notifications);
    setNotificationsPending(false);
    setNotificationsError(reason);
  };
  // 理由はこの画面で受けた失敗を先に、無ければ写しの理由(通知を出そうとして許可が無いと分かったとき)。答えを待つあいだは出さない。
  const notificationsReason = notificationsError ?? (notificationsPending ? null : notificationsNotice);
  const vimLabelId = useId();
  const vimHintId = useId();
  const updateGroupId = useId();
  const updateLabelId = useId();
  const updateHintId = useId();
  const close = () => ui.getState().closeSettings();
  const { terminal, interface: screen } = fontSizes;
  const allDefault =
    [terminal, screen, translucency.window, translucency.terminal].every(isDefault) && fontFamily === null;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog === null) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!dialog.open) dialog.showModal();
    dialog.querySelector<HTMLElement>("[role=spinbutton]")?.focus();
    // Esc は <dialog> の cancel にもなる(フォーカスが中に無いとき)。閉じるのは状態で行う。
    const onCancel = (event: Event) => {
      event.preventDefault();
      ui.getState().closeSettings();
    };
    dialog.addEventListener("cancel", onCancel);
    return () => {
      dialog.removeEventListener("cancel", onCancel);
      if (dialog.open) dialog.close();
      if (previous?.isConnected) previous.focus();
    };
  }, [ui]);

  // 「既定に戻す」が無効になったとき、フォーカスが行き場を失っていれば「完了」へ移す(設定画面の外へ落とさない)。
  // WebKit はボタンをマウスで押してもボタンにフォーカスせず、<dialog> 自身に置くので、それも行き場が無いとみなす。
  useEffect(() => {
    if (!allDefault) return;
    const active = document.activeElement;
    const lost =
      active === null ||
      active === document.body ||
      active === dialogRef.current ||
      (active instanceof HTMLButtonElement && active.disabled);
    if (lost) doneRef.current?.focus();
  }, [allDefault]);

  const onKeyDown = (event: KeyboardEvent<HTMLDialogElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      close();
      return;
    }
    if (findBinding(ui.getState().shortcuts, event, MENU_RECEIVERS)?.command === "terminal.close-tab") {
      // 設定画面を開いているあいだの ⌘W は設定画面だけを閉じる(【要確認】3)。
      event.preventDefault();
      close();
      return;
    }
    if (event.key === "Enter" && !event.metaKey && !event.ctrlKey && !event.altKey) {
      // ボタンの上の Return はそのボタンを押す(既定の動作)。それ以外では「完了」と同じ。
      if (event.target instanceof HTMLButtonElement) return;
      event.preventDefault();
      close();
      return;
    }
    if (event.key !== "Tab") return;
    // Tab の移動は自分で行う(macOS の既定では Tab がボタンに止まらないため。端で反対側に回る)。
    event.preventDefault();
    const focusable = [...event.currentTarget.querySelectorAll<HTMLElement>(FOCUSABLE)];
    if (focusable.length === 0) return;
    const current = focusable.indexOf(document.activeElement as HTMLElement);
    const step = event.shiftKey ? -1 : 1;
    const next = current < 0 ? 0 : (current + step + focusable.length) % focusable.length;
    focusable[next]?.focus();
  };

  return (
    <dialog
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      className="settings-sheet"
      data-testid="settings-dialog"
      onKeyDown={onKeyDown}
    >
      <h2 id={titleId} className="settings-sheet__title">
        設定
      </h2>

      <section className="settings-sheet__group" aria-labelledby={fontGroupId}>
        <h3 id={fontGroupId} className="settings-sheet__group-title">
          文字の大きさ
        </h3>
        <div className="settings-sheet__rows">
          <div className="settings-row" data-testid="font-size-row-terminal">
            <div className="settings-row__text">
              <span className="settings-row__label">ターミナルとエディタ</span>
            </div>
            <ValueStepper
              label="ターミナルの文字の大きさ"
              size={terminal}
              unit={POINTS}
              upLabel="大きくする"
              downLabel="小さくする"
              onStep={(delta) => void actions.stepFontSize("terminal", delta)}
            />
          </div>
          <div className="settings-row" data-testid="font-size-row-interface">
            <div className="settings-row__text">
              <span className="settings-row__label">画面</span>
              <span className="settings-row__hint">サイドバー・タブ・ツリー・メニューの文字</span>
            </div>
            <ValueStepper
              label="画面の文字の大きさ"
              size={screen}
              unit={POINTS}
              upLabel="大きくする"
              downLabel="小さくする"
              onStep={(delta) => void actions.stepFontSize("interface", delta)}
            />
          </div>
          <FontFamilyField value={fontFamily} onCommit={actions.setTerminalFontFamily} />
        </div>
      </section>

      <section className="settings-sheet__group" aria-labelledby={appearanceGroupId}>
        <h3 id={appearanceGroupId} className="settings-sheet__group-title">
          外観
        </h3>
        <div className="settings-sheet__rows">
          <div className="settings-row" data-testid="theme-row">
            <div className="settings-row__text">
              <span className="settings-row__label">テーマ</span>
            </div>
            <SegmentedRadio
              label="テーマ"
              options={THEME_OPTIONS}
              value={theme}
              onChange={(next) => void actions.setTheme(next)}
              itemClassName="settings-segmented__item"
              testId="theme-switch"
            />
          </div>
          <div className="settings-row" data-testid="terminal-color-scheme-row">
            <div className="settings-row__text">
              <span className="settings-row__label">ターミナルの配色</span>
            </div>
            <SegmentedRadio
              label="ターミナルの配色"
              options={TERMINAL_COLOR_SCHEME_OPTIONS}
              value={terminalColorScheme}
              onChange={(next) => void actions.setTerminalColorScheme(next)}
              itemClassName="settings-segmented__item"
              testId="terminal-color-scheme-switch"
            />
          </div>
          <div className="settings-row" data-testid="translucency-row-window">
            <div className="settings-row__text">
              <span className="settings-row__label">ウィンドウの透過</span>
              <span className="settings-row__hint">サイドバーと上部の帯</span>
            </div>
            <ValueStepper
              label="ウィンドウの透過"
              size={translucency.window}
              unit={PERCENT}
              step={translucency.window.step}
              upLabel="透過を強くする"
              downLabel="透過を弱くする"
              onStep={(delta) => void actions.stepTranslucency("window", delta)}
            />
          </div>
          <div className="settings-row" data-testid="translucency-row-terminal">
            <div className="settings-row__text">
              <span className="settings-row__label">ターミナルの背景の透過</span>
            </div>
            <ValueStepper
              label="ターミナルの背景の透過"
              size={translucency.terminal}
              unit={PERCENT}
              step={translucency.terminal.step}
              upLabel="透過を強くする"
              downLabel="透過を弱くする"
              onStep={(delta) => void actions.stepTranslucency("terminal", delta)}
            />
          </div>
        </div>
      </section>

      <section className="settings-sheet__group" aria-labelledby={terminalGroupId}>
        <h3 id={terminalGroupId} className="settings-sheet__group-title">
          ターミナル
        </h3>
        <div className="settings-sheet__rows">
          <div className="settings-row" data-testid="middle-click-paste-row">
            <div className="settings-row__text">
              <span id={middleClickLabelId} className="settings-row__label">
                選択して真ん中クリックで貼り付け
              </span>
              <span id={middleClickHintId} className="settings-row__hint">
                選んだ文字はクリップボードに入れない
              </span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={middleClickPaste}
              aria-labelledby={middleClickLabelId}
              aria-describedby={middleClickHintId}
              className="settings-switch"
              data-testid="middle-click-paste-switch"
              onClick={() => void actions.setMiddleClickPaste(!middleClickPaste)}
            >
              <span className="settings-switch__thumb" aria-hidden="true" />
            </button>
          </div>
          <div className="settings-row" data-testid="notifications-row">
            <div className="settings-row__text">
              <span id={notificationsLabelId} className="settings-row__label">
                macOS の通知を出す
              </span>
              <span
                id={notificationsHintId}
                className={notificationsReason === null ? "settings-row__hint" : "settings-row__hint settings-row__hint--error"}
                data-testid="notifications-hint"
                role="status"
              >
                {notificationsReason ?? "ベルなどを受けたとき、見ていなければ。出力の中身は載せない"}
              </span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={notifications}
              aria-busy={notificationsPending}
              aria-labelledby={notificationsLabelId}
              aria-describedby={notificationsHintId}
              className="settings-switch"
              data-testid="notifications-switch"
              onClick={() => void toggleNotifications()}
            >
              <span className="settings-switch__thumb" aria-hidden="true" />
            </button>
          </div>
        </div>
      </section>

      <section className="settings-sheet__group" aria-labelledby={editorGroupId}>
        <h3 id={editorGroupId} className="settings-sheet__group-title">
          エディタ
        </h3>
        <div className="settings-sheet__rows">
          <div className="settings-row" data-testid="editor-vim-row">
            <div className="settings-row__text">
              <span id={vimLabelId} className="settings-row__label">
                Vim のキー操作
              </span>
              <span id={vimHintId} className="settings-row__hint">
                Markdown のエディタで使う。:w で保存
              </span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={vim}
              aria-labelledby={vimLabelId}
              aria-describedby={vimHintId}
              className="settings-switch"
              data-testid="editor-vim-switch"
              onClick={() => void editor.setVim(!vim)}
            >
              <span className="settings-switch__thumb" aria-hidden="true" />
            </button>
          </div>
        </div>
      </section>

      <section className="settings-sheet__group" aria-labelledby={updateGroupId}>
        <h3 id={updateGroupId} className="settings-sheet__group-title">
          アップデート
        </h3>
        <div className="settings-sheet__rows">
          <div className="settings-row" data-testid="check-updates-row">
            <div className="settings-row__text">
              <span id={updateLabelId} className="settings-row__label">
                起動時に新しい版を確かめる
              </span>
              <span id={updateHintId} className="settings-row__hint">
                GitHub の Releases に問い合わせる
              </span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={checkUpdates}
              aria-labelledby={updateLabelId}
              aria-describedby={updateHintId}
              className="settings-switch"
              data-testid="check-updates-switch"
              onClick={() => void actions.setCheckUpdates(!checkUpdates)}
            >
              <span className="settings-switch__thumb" aria-hidden="true" />
            </button>
          </div>
        </div>
      </section>

      <section className="settings-sheet__group" aria-labelledby={shortcutGroupId}>
        <h3 id={shortcutGroupId} className="settings-sheet__group-title">
          ショートカット
        </h3>
        <div className="settings-sheet__rows">
          <div className="settings-row">
            <div className="settings-row__text">
              <span className="settings-row__hint settings-row__hint--body">キーは設定ファイル(settings.toml)で変えます</span>
            </div>
            <button type="button" className="button" onClick={() => void actions.openSettingsFile()}>
              設定ファイルを開く…
            </button>
          </div>
        </div>
      </section>

      <div className="settings-sheet__actions">
        <button
          type="button"
          className="button settings-sheet__reset"
          disabled={allDefault}
          onClick={() => void actions.resetAppearance()}
        >
          既定に戻す
        </button>
        <button ref={doneRef} type="button" className="button button--primary" onClick={close}>
          完了
        </button>
      </div>
    </dialog>
  );
}
