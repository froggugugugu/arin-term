# Architecture Decision Records

| # | タイトル | ステータス | 日付 |
|---|---------|-----------|------|
| ADR-001 | [ターミナルエンジンに xterm.js を使い、描画は DOM・全角幅は unicode11 にする(M1 の Go/No-Go と M4 の決定)](ADR_001_terminal-engine.md) | Accepted(M4 の決定で 2026-11-16 に更新) | 2026-11-15 |
| ADR-002 | [ロジック層の置き場所と依存方向の強制方法](ADR_002_logic-placement.md) | Accepted | 2026-11-14 |
| ADR-003 | [画面のフレームワークに React と zustand を使う](ADR_003_ui-framework.md) | Accepted | 2026-11-14 |
| ADR-004 | [PTY のクレートと出力の流し方](ADR_004_pty.md) | Accepted | 2026-11-14 |
| ADR-005 | [設定ファイルの形式](ADR_005_settings-format.md) | Accepted | 2026-11-14 |
| ADR-006 | [テストの構成と画面の自動テストの方式](ADR_006_test-structure.md) | Accepted | 2026-11-14 |
| ADR-007 | [M3 のゴミ箱の方式、アプリ内のドラッグ、ツリーの仮想スクロール、M3 で足す依存](ADR_007_finder-integration.md) | Proposed(ゴミ箱は【検証中】) | 2026-11-15 |
| ADR-008 | [React のフックの検査に Biome を使う](ADR_008_hooks-lint.md) | Accepted | 2026-11-15 |
| ADR-009 | [M2 で arin-platform に足す依存](ADR_009_m2-platform-deps.md) | Accepted | 2026-11-15 |
| ADR-010 | [ウィンドウの地を macOS のすりガラス(vibrancy)にする](ADR_010_window-translucency.md) | Accepted(実機の見た目は確認待ち) | 2026-11-15 |
| ADR-011 | [タイル表示の状態は Rust が持ち、画面は M2 のターミナルの置き場所の仕組みで複数枚を出す](ADR_011_tile-view.md) | Proposed(本人の了承は T50a) | 2026-11-15 |
| ADR-012 | [ショートカットのキーを `settings.toml` の `[shortcuts]` で変えられるようにする(M4.5)](ADR_012_keybindings.md) | Proposed(【要確認】4 点。本人の了承は T66c) | 2026-11-16 |
| ADR-013 | [ターミナルと画面の文字の大きさを、⌘, で開く設定画面で変え、`state.json` に保存する(M4.6)](ADR_013_font-size-settings.md) | Proposed(【要確認】5 点。本人の了承は T73a) | 2026-11-16 |
| ADR-014 | [透過の設定(ウィンドウとターミナルの背景)、タイルの番号キー(⌘1〜9)、Shift+Enter の改行(M4.7)](ADR_014_translucency-tile-keys-newline.md) | Proposed(本人の確認待ち) | 2026-11-17 |
| ADR-015 | [Markdown のファイルを、ターミナルのタブと並ぶエディタのタブで編集・プレビューする(M4.8)](ADR_015_markdown-editor.md) | Accepted(【要確認】3 点は本人が 2026-11-17 に了承。実機の確認は T86a) | 2026-11-17 |
| ADR-016 | [テーマ(システム・ライト・ダーク)を設定画面で選び、アプリの外観で切り替える](ADR_016_theme-mode.md) | Accepted(実機の見た目は本人の確認待ち) | 2026-11-21 |
| ADR-017 | [Markdown のプレビューで Mermaid の図を出し、エディタに「/」コマンドを足す](ADR_017_mermaid-slash.md) | Accepted(実機の見た目は本人の確認待ち) | 2026-11-22 |
| ADR-018 | [新しい版を GitHub の Releases に問い合わせて知らせる(設定で ON にしたときだけ)](ADR_018_update-check.md) | Accepted(実機の見た目は本人の確認待ち) | 2026-11-23 |
| ADR-019 | [プロジェクトとタブをドラッグで並べ替え、タブの右クリックでまとめて閉じる](ADR_019_reorder-and-tab-menu.md) | Accepted(実機の手触りは本人の確認待ち) | 2026-11-24 |
| ADR-020 | [ターミナルの選択を真ん中クリックで貼り付け、右クリックのメニューでコピー・ペーストする](ADR_020_terminal-selection-paste.md) | Accepted(実機の手触りは本人の確認待ち) | 2026-11-28 |
| ADR-021 | [右クリックのメニューから新規ターミナルを開く(ツリーではそのフォルダで開く)](ADR_021_new-terminal-context-menu.md) | Accepted(実機の手触りは本人の確認待ち) | 2026-12-02 |
| ADR-022 | [ファイルツリーの複数の選択と、まとめてのドラッグ](ADR_022_tree-multi-select.md) | Accepted(実機の手触りは本人の確認待ち) | 2026-12-05 |
| ADR-023 | [プロジェクトのカードをターミナルへドラッグして、ルートのパスを挿入する](ADR_023_project-drag-insert.md) | Accepted(実機の手触りは本人の確認待ち) | 2026-12-07 |
| ADR-024 | [M6(日常の磨き)の決定と進め方](ADR_024_m6-decisions.md) | Proposed(本人の確認待ち。【仮定】で進める分だけ実装) | 2026-12-19 |
| ADR-025 | [ターミナルの URL を ⌘クリックで既定のブラウザで開く(ブラウザを開く規則の変更)](ADR_025_open-url.md) | Accepted(実機の手触りは本人の確認待ち) | 2026-12-19 |
| ADR-026 | [アテンションで macOS 通知を出す(設定で ON にしたときだけ)](ADR_026_notifications.md) | Accepted(許可の出方と見た目は署名済みの .app での本人の確認待ち) | 2026-12-19 |
| ADR-027 | [M6 の残りの本人の決定(⌘1〜9 の使い分け・ターミナルの配色・フォントの種類)](ADR_027_m6-remaining-decisions.md) | Accepted(実機の見た目・手触りは本人の確認待ち) | 2026-12-20 |
| ADR-028 | [Finder などアプリの外からツリーへ落とした項目をコピーする(絶対パスの規則の例外)](ADR_028_external-drop-copy.md) | Accepted(実機の座標と手触りは本人の確認待ち) | 2026-12-20 |

候補の出どころは `ARCH_multi-terminal.md` §14。
