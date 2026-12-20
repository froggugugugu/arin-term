# プロジェクト情報

## 概要

macOS 向けのライト・マルチターミナル「Arin」(Tauri 2、arm64、最低 OS 15.0)。M0(骨格)と M1(ターミナル 1 枚。ログインシェル・PTY・xterm.js・コピー/ペースト)の実装が済み、M1 は本人が Go と判定した(`output/design/ADR_001_terminal-engine.md`)。
M2(プロジェクトの登録・カード一覧・タブ・ペインの分割・`state.json` の保存・ルートへの追従・終了の確認)、M3(ファイルツリー・ファイル操作・ドラッグ・ショートカット)、M4(タイル表示・ページ送り・拡大・アテンションの印)の実装が済み、M2〜M4 は本人の完了確認待ち。M4.5(ショートカットの設定)の実装が済み、本人の完了確認待ち(ADR-012)。M4.6(文字の大きさの設定画面。値は `state.json`)の実装が済み、本人の完了確認待ち(ADR-013)。M4.7(透過・タイルの番号キー・Shift+Enter の改行。ADR-014)と M4.8(`.md`・`.markdown` だけのエディタのタブ。編集・プレビュー・保存・Vim の切替。ADR-015)の実装が済み、本人の完了確認待ち。テーマの切替(システム・ライト・ダーク。値は `state.json`。ADR-016)とファイルツリーの矢印キーの実装が済み、本人の確認待ち。Markdown のプレビューの Mermaid の図とエディタの「/」コマンド(ADR-017)の実装が済み、本人の確認待ち。新しい版の確認(設定で ON にしたときの起動時と、メニューの「アップデートを確認…」。GitHub の Releases に問い合わせ、ページを開くボタンを出す。ADR-018)の実装が済み、本人の確認待ち。プロジェクトとタブ(タブ表示。同じ種類の中だけ)のドラッグでの並べ替えと、タブの右クリックの「タブを閉じる」「ほかのタブを閉じる」「これより右を閉じる」(ADR-019)の実装が済み、本人の確認待ち。ターミナルの選択を真ん中クリックで貼り付け(アプリの中だけに持つ。既定 ON)と、右クリックのコピー・ペースト・すべてを選択(ADR-020)の実装が済み、本人の確認待ち。右クリックのメニューの「新規ターミナル」(タブ・タブバーの余白・ターミナルの中。ツリーではそのフォルダを作業フォルダにして開く。ADR-021)の実装が済み、本人の確認待ち。ファイルツリーの複数の選択(⌘クリック・⇧クリック・⇧↑・⇧↓)と、選んだ項目をまとめてドラッグで移す・写す操作(ADR-022)の実装が済み、本人の確認待ち。プロジェクトのカードをターミナルへドラッグしてルートの絶対パスを挿入する操作(ADR-023)の実装が済み、本人の確認待ち。ターミナルの URL の ⌘クリックで既定のブラウザで開く操作(ADR-025)と、⌘F のスクロールバックの検索(T61a)の実装が済み、本人の確認待ち。アテンションの macOS 通知(設定で ON にしたときだけ。T57f、ADR-026)の実装が済み、署名済みの `.app` での本人の確認待ち。⌘1〜9 のタブ表示でのプロジェクトの選択(タイル表示は今までどおりタイル)と、ターミナルの配色(テーマに合わせる・いつもダーク)とターミナル・エディタのフォントの名前(値はどちらも `state.json`)の設定(ADR-027)の実装が済み、本人の確認待ち。Finder などアプリの外からツリーへ落とした項目のコピー(必ずコピー。パスは Rust が預かる。ADR-028)の実装が済み、本人の確認待ち。ツリーの右クリックのメニューの「このアプリケーションで開く」(ファイル 1 つ。OS が挙げるアプリの候補から選んで開く。T59f)の実装が済み、本人の確認待ち。描画は DOM、全角幅は `unicode11` に固定(ADR-001)。設定ファイル `settings.toml` は M4.5 で `[shortcuts]` だけ読む(ほかの設定は未実装)。設計は `output/design/ARCH_multi-terminal.md`、進捗は `output/tasks/PROGRESS.md`。

## コマンド

正本は `package.json` の scripts。

```bash
npm run dev            # Tauri の開発起動(Vite は 1420 番)
npm run dev:web        # Vite の開発サーバーだけ
npm run build          # tsc -b && vite build && cargo build --workspace
npm test               # vitest + cargo test + node --test "scripts/*.test.mjs"
npm run lint           # tsc -b + biome lint(フックの 2 規則)+ clippy -D warnings + cargo fmt --check + 境界検査
npm run test:coverage  # 行 80% を src/logic と arin-core に課す(testreport/coverage/)
npm run gen:types      # Rust の型から src/ipc/generated/ を再生成
npm run e2e            # Playwright(WebKit、Vite の画面に対して)
npm run screenshots    # README と紹介ページの画像を docs/media/ に撮り直す(e2e/screenshots/。npm run e2e には入らない)
npm run screenshots:pages  # 紹介ページ(.github/pages/index.html)を幅 390・1280、ライト・ダークで開き、横にはみ出さないかを見て testreport/pages/ に撮る
npm run app            # 配布用 .app(tauri build --target aarch64-apple-darwin)
npm run app:debug      # デバッグ版の .app(target/aarch64-apple-darwin/debug/bundle/macos/。[arin:verify] が出る)
npm run smoke          # .app を一時の状態フォルダで起動し準備完了とターミナルの出力を確認、続けて壊れた state.json で起動(先に npm run app)
                       #   -- --tiles で 9 プロジェクトのタイル表示で 1 回だけ起動し、シェルが 9 個揃うまで確認
                       #   -- --settings で、設定ファイルを置いた一時の状態フォルダで 1 回起動し、設定の診断の行と、設定ファイルが変わっていないことを確かめる
                       #   -- --fonts で、文字の大きさを入れた state.json で 1 回起動する
                       #   -- --env=NAME=VALUE(繰り返し可)でアプリに環境変数を足す、-- --app=<パス> で .app を指定
npm run perf           # 性能の計測(記録だけで失敗しない。結果は testreport/perf/。先に npm run app)
                       #   -- --tree-files=<数> でツリーの見本のファイル数(既定 100000、100 以上)
npm run dist:mac       # 配布物 release/Arin-<版>-arm64.dmg・.zip(署名の環境変数が無ければ ad-hoc で最後まで作る。
                       #   Developer ID の署名・公証は本人だけが実行する。docs/release-notarization.md)
npm run licenses       # 配布物に入る依存のライセンス全文 THIRD_PARTY_LICENSES.md を作り直す(依存を変えたら実行してコミット)
npm run licenses:check # THIRD_PARTY_LICENSES.md が依存と合っているかだけ確かめる(違えば失敗。release.yml が実行)
```

アプリ独自の環境変数は `ARIN_STATE_DIR`(状態フォルダの差し替え。絶対パス)と `ARIN_SMOKE`(`1` でスモークの印。差し替え時だけ)だけ。M1 の検証用の `ARIN_RENDERER`・`ARIN_UNICODE`・`ARIN_VERIFY_GRID` は M4 で外した(指定しても読まない)。

## 技術スタック

| カテゴリ | 技術 |
| -------- | ---- |
| アプリ基盤 | Tauri 2.13.0(tauri-build 2.8.0、muda 0.22.1。Rust 1.98.1、edition 2024) |
| 画面 | React 19.3.1、zustand 5.1.0(vanilla ストア)、Vite 8.4.1、TypeScript 7.0.2 |
| ターミナル | @xterm/xterm 6.0.0(DOM 描画。addon-fit 0.11.0、addon-unicode11 0.9.0、addon-search 0.16.0(⌘F の検索。T61a))、portable-pty 0.9.0 |
| Markdown エディタ(`src/editor/codemirror/` だけ) | codemirror 6.0.2、@codemirror/autocomplete 6.20.4・state 6.7.6・view 6.44.2・lang-markdown 6.5.3・language 6.13.1・commands 6.11.2・search 6.7.3、@lezer/markdown 1.8.3・highlight 1.2.5・common 1.5.7、@replit/codemirror-vim 6.4.0(推移的な @codemirror/lint は `overrides` で 6.9.7。ADR-015) |
| Markdown のプレビューの図(`src/editor/mermaid/` だけ) | mermaid 12.4.1(推移的な dompurify は 3.5.1、cytoscape は 3.34.4 に `overrides` で固定。ADR-017) |
| ファイルの監視 | notify 9.0.0(FSEvents) |
| 設定ファイルの解析(`arin-platform` だけ) | toml 1.2.1(`default-features = false`、`std`・`parse`。Tauri と同じ版。公開から 2 週間未満の例外を本人が認めた。ADR-012) |
| macOS の API(`arin-platform` だけ) | objc2 0.6.5、objc2-foundation 0.3.2、objc2-app-kit 0.3.2、libc 0.2.191、base64 0.23.1(どれも Tauri と同じ版。ADR-009)、objc2-user-notifications 0.3.2・block2 0.6.2(アテンションの macOS 通知。どちらも Cargo.lock に同じ版が載っていた。ADR-026) |
| フックの検査 | @biomejs/biome 2.6.10(`useExhaustiveDependencies`・`useHookAtTopLevel` だけ。ADR-008) |
| 型の生成 | ts-rs 12.0.1(Rust → `src/ipc/generated/`) |
| テスト | Vitest 5.1.2、cargo test、node --test、Playwright 1.65.2(WebKit)、cargo-llvm-cov |
| 実行環境 | Node 24 以上 |

## ルーティング

なし(単一ウィンドウ。ルート部品は `AppShell`)。

## ストア一覧

| ストア | 責務 |
| ------ | ---- |
| `appStore`(`src/state/appStore.ts`) | Rust から届いた `AppSnapshot` を丸ごと置き換えて持つ。起動失敗の原因も持つ |
| `treeStore`(`src/state/treeStore.ts`) | ファイルツリーの一覧・開閉・選択(`tree-changed` で読み直す) |
| `uiStore`(`src/state/uiStore.ts`) | 表示だけの状態(終了の確認・削除の確認・タブをまとめて閉じる確認(ADR-019)・カードとツリーのメニュー・名前の入力・衝突の確認・ショートカットの表・設定の知らせ・設定画面の開閉・閉じた知らせ。M4.8 でエディタのタブごとの表示の切替・帯・プレビューの木、閉じる確認、保存の衝突の確認、開いたあとのフォーカス)。Rust には送らない |

エディタの操作と写しへの追従は `src/state/editorController.ts`(ストアではない。`main.tsx` が作る)、部品は `src/editor/EditorManager.ts` が React の外で持つ。

## 制約事項

- パスエイリアス: なし(相対 import)
- E2E テスト: `npm run e2e`。CI(`.github/workflows/ci.yml`、macos-26)は lint・test・build・e2e を実行
- 依存の更新: Dependabot(`.github/dependabot.yml`。週 1 回、公開から 7 日たった版だけ。脆弱性の修正はすぐ)。minor・patch は CI が通れば自動でマージ(`dependabot-automerge.yml`。main のルールセットの必須の検査 `check` が前提)。major と、Tauri・Tauri に版を合わせるクレートは人が見る
- 週次の検査: `.github/workflows/security.yml`(月曜の朝。`npm audit`・`cargo audit` の結果を issue「週次のセキュリティ検査」に書き、`THIRD_PARTY_LICENSES.md` がずれていれば作り直した pull request を出す)
- Git Hooks: なし
