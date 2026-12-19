# M6 日常の磨き — 分解し直した計画(T55 の成果物)

- 作成: 2026-12-19(planner。読み取りだけで調べた。ソースは変えていない)
- 元の計画: `output/tasks/PLAN_multi-terminal.md` の「M6 日常の磨き」(T55〜T62)。進捗: `output/tasks/PROGRESS.md` §2
- 表記: 「事実」はソースを読んで確かめたこと(根拠のパスを添える)。「推測」「未確認」は確かめていないこと
- 調べきれなかった点: 時間の上限で途中で打ち切った。FR ごとの判定のうち、一部の細かい点は「未確認」と書いた

---

## 1. 要約

- 対象の 20 FR のうち 済み 3(FR-019・057・058)、一部 7(FR-005・012・020・033・045・049・062)、未 10(FR-006・011・018 の Quick Look・021・031・032・034・038・046・047)
- 計画の外で先に入った機能(ADR-012・013・016・019・021・022)で、並べ替え・フォルダからの新規ターミナル・破損時の退避・複数選択・文字の大きさは済んでいる
- 実装タスクは 21 件(T55a〜T62a。T62 の人間ゲートは別)。どれも半日以内を目安に切った
- 先に着手するもの: T57a(カードの印とタブのバッジ。画面だけ)、T59d(複数のパスのコピー)、T58a(プロジェクトの表示名の変更)
- 新しい依存が要るもの: T61a(`@xterm/addon-search`)、T57f(通知。`objc2-user-notifications` か `tauri-plugin-notification`)、T59f(推測: `objc2-app-kit` の機能フラグの追加)。境界の規則に触れるもの: T61b(ブラウザで URL を開く)、T60a(外から来た絶対パス)、T59e(書き込みの新しい経路)
- 見送りを勧めるもの: Finder・他アプリへのドラッグ(FR-031 の後半)、取り消し ⌘Z(FR-032)、Quick Look(FR-018)
- 【要確認】は 9 件(§7)。とくに ⌘1〜9 の意味(FR-006 とタイルの番号キーの衝突)と、ターミナルの配色をライトに追従させるか

---

## 2. FR ごとの現状

| FR | PRD の受け入れ条件(要旨) | 判定 | 根拠(事実) | 足りないもの |
| -- | ------------------------- | ---- | ------------ | ------------ |
| FR-005 | カードのドラッグで並べ替え・再起動後も同じ順。表示名を変えられ、フォルダ名は変わらない | 一部 | 並べ替えは済み(`crates/arin-core/src/workspace/tabs.rs` の `move_project`、`src-tauri/src/commands/project.rs` の `move_project`、ADR-019)。表示名の保存値 `customName` はある(`crates/arin-core/src/project/store.rs` の `custom_name`) | 表示名を変える操作(コマンド・メニュー・入力欄)が無い。コマンドの一覧に無い(`src-tauri/src/commands/project.rs`) |
| FR-006 | ⌘1〜⌘9 で 1〜9 番目のプロジェクトを選ぶ | 未 | ⌘1〜9 はタイルの番号キー `view.focus-tile-1`〜`-9` に割り当て済み(`src/ipc/generated/defaultShortcuts.json`、ADR-014)。タブ表示では何もしない(`output/reports/test/M4.7_acceptance.md`) | プロジェクトの切替。キーの衝突の解き方(【要確認】1) |
| FR-011 | git リポジトリ・worktree ならカードにブランチ名。git でなければ出さない。状態を変えない | 未 | `GitInfoPort` は設計書にだけある(ARCH §5.3)。`crates/` に該当のモジュールが無い。カードに表示が無い(`src/ui/projects/ProjectCard.tsx` の注記「M6」) | 全部 |
| FR-012 | シェル以外が前面のあいだカードに実行中の印。終わると消える | 一部 | 前面の判定は済み(`crates/arin-core/src/ports/pty.rs` の `Foreground`、`crates/arin-platform/src/pty/native.rs` の `foreground`)。使うのは削除と終了の確認だけ(`src-tauri/src/sessions.rs` の `running_terminals`) | 定期の調査(ARCH §7.1 は「1 秒の見回りは M6【仮定】」)、写しへの載せ方、カードの印 |
| FR-018(Quick Look) | スペースで Quick Look | 未 | 該当のコードが無い。ARCH §15.3 #8 は未検証 | 全部(見送りの候補。§6) |
| FR-019 | フォルダの右クリックからそのフォルダを cwd にした新規タブ | 済み | `src/logic/menu/treeMenu.ts` の「新規ターミナル」、`src-tauri/src/commands/tree.rs` の `new_terminal_at`(ADR-021)。メニューの文言は PRD の「ここでターミナルを開く」と違う(本人が ADR-021 で選んだ文言) | なし(実機の手触りは本人の確認待ち) |
| FR-020 | 切り替えて戻ると展開状態が保たれる。再起動で復元 | 一部 | 前半は済み(推測に近い事実: `src/state/treeStore.ts` の `trees` がプロジェクトごとに表示モデルを持ち、切り替えても捨てない)。後半は未(`crates/arin-core/src/project/store.rs` の `TreePrefs` は `show_hidden` だけ。注記「`expanded` は M6(T59)」) | `state.json` の `projects[].tree.expanded` の読み書き、画面からの送信、起動時の復元 |
| FR-021 | 入力のたびにファイル名で絞り込む | 未 | `src/logic/tree/treeModel.ts` に絞り込みが無い | 全部 |
| FR-031 | Finder からツリーへ落とすとコピー(⌘で移動)。ツリーから Finder・他アプリへ渡せる | 未 | ウィンドウへのドロップはフォルダの登録だけ(`src-tauri/src/lifecycle.rs` の `WindowEvent::DragDrop` → `on_paths_dropped`) | 前半(外からツリーへのコピー)、後半(外へのドラッグ。見送りの候補) |
| FR-032 | 移動・名称変更・ゴミ箱・新規作成の直後の ⌘Z で 1 操作戻る | 未 | 該当のコードが無い | 全部(見送りの候補。§6) |
| FR-033 | ⌘クリック・⇧クリックで複数選択。パスのコピーは改行区切り。ターミナルへの挿入は空白区切り | 一部 | 複数選択とまとめてのドラッグは済み(ADR-022、`src/logic/tree/treeModel.ts` の `selection`)。ドラッグでの挿入は複数のパスを空白区切りで入れる(`crates/arin-core/src/paths/format.rs` の `insertion_text`) | パスのコピーが 1 件だけ(`src-tauri/src/commands/desktop.rs` の `copy_entry_path` は `path` 1 つ)。複数選択のあいだメニューの「パスをコピー」「挿入」は薄くなる(ADR-022) |
| FR-034 | 「このアプリケーションで開く」のサブメニュー。「複製」で同じ階層に複製 | 未 | `src/logic/menu/treeMenu.ts` に項目が無い。`src/logic/dnd/dropTarget.ts` の注記「複製は M6」 | 全部 |
| FR-038 | 外から変わったファイルに目印、30 秒で消える。折りたたんだフォルダの中の変更はフォルダに目印 | 未 | `tree-changed` はフォルダの一覧だけを運ぶ(`src/ipc/generated/TreeChange.ts` の `dirs`、`crates/arin-core/src/tree/changes.rs` の `summarize_changes`)。`src/logic/tree/treeModel.ts` の注記「折りたたまれた祖先の目印は M6」 | 変わった項目のパスを運ぶこと、目印の表示と時間切れ |
| FR-045 | 見ていないタブで BEL・OSC 9/777 → カードに小さな印、タブにバッジ。表示すると消える。設定で macOS 通知 | 一部 | 検出と消す規則は済み(`crates/arin-core/src/terminal/osc.rs`、`attention.rs`、写しの `TerminalTabSnapshot.attention`)。画面はタイルのタイトルとページ送りだけ(`src/ui/terminals/TileTitleBar.tsx`、`PageControl.tsx`) | カードの印(`ProjectCard.tsx`)、タブのバッジ(`TabBar.tsx`)、macOS 通知 |
| FR-046 | タブ名に実行中のプロセス名が自動で出る。手で変えられる | 未 | 写しの `label` は「ターミナル N」固定(`src/ipc/generated/TerminalTabSnapshot.ts`)。名前を変えるコマンドが無い | 全部 |
| FR-047 | ⌘F でスクロールバック内を検索。URL の ⌘クリックで開く | 未 | xterm.js のアドオンは fit と unicode11 だけ(`src/terminal/xterm/XtermEngine.ts`) | 全部 |
| FR-049 | 設定ファイルでフォント・サイズ・配色を変えると反映。配色がライト・ダークに追従 | 一部 | 大きさは設定画面と `state.json` で済み(ADR-013)。アプリの外観のライト・ダークは済み(ADR-016)。設定ファイルは `[shortcuts]` だけを読む(`crates/arin-core/src/settings/mod.rs`) | フォントの種類。ターミナルの配色(地は常に黒の透過 `--color-terminal-bg`、文字は xterm.js の既定。`src/ui/design/tokens.css`、`XtermEngine.ts`)。【要確認】2・3 |
| FR-057 | 設定が 1 つのテキストファイルで、エディタで読み書きできる | 済み(条件付き) | `settings.toml`(ADR-005・012、`crates/arin-platform/src/storage/settings_file.rs`)。ただし文字の大きさ・透過・テーマは本人の決定で `state.json` に置いた(ADR-013・014・016) | PRD への反映(FR-049 の分割・N5 との線引き)は本人の判断のまま(T73b) |
| FR-058 | 壊れた状態ファイルで起動し、退避して空で始める | 済み | `src-tauri/src/persistence.rs` の `quarantine`。スモークが壊れた `state.json` で起動を確かめる(`docs/project.md` の `npm run smoke`) | なし |
| FR-062 | ライト・ダークで着色したタイトルの文字が読める。プロジェクト色でターミナルの地が変わらない | 一部 | 目印の色のコントラスト比の検査がある(`src/ui/design/palette.test.ts`)。ターミナルの地はプロジェクト色に依らない(`tokens.css` の `--color-terminal-bg`)。着色は小さな丸い印で、タイトルを塗っていない(`M4_acceptance.md` の FR-060 の項。本人の了承待ち) | ライト・ダークの目視(人間)。未確認 |

件数: 済み 3 / 一部 7 / 未 10(未確認として残した FR は無い。細かい点の未確認は表の中に書いた)。

---

## 3. 設計書 §15.3 の決定

| # | 項目 | 決定 | 理由 |
| - | ---- | ---- | ---- |
| 5 | Finder・他アプリへのドラッグ | 【仮定】M6 では作らない(見送り。§6)。作るときは A(ウィンドウの外へ出たら macOS のドラッグに切り替える) | B はアプリ内のドラッグ(ADR-007・019・022・023 で積み上げた pointer の自前実装)を全部作り直すことになる。A なら既存を壊さない |
| 6 | 外からの ⌘ドロップ=移動 | 【仮定】B: 外からはコピーだけにする | FR-035(ツリーの操作はルート配下だけを変える)と矛盾しない。登録外のファイルを動かす(消すのと同じ効果)経路を作らない。PRD の AC「⌘で移動」と食い違うので【要確認】5 |
| 8 | Quick Look | 【仮定】M6 では作らない(見送り)。作るときは A(`QLPreviewPanel`) | B の `qlmanage -p` はデバッグ用の道具で、閉じ方・前面の扱いが Finder と違う。A は新しいクレート(`objc2-quick-look-ui`。objc2 0.6.5 系の版が要る。公開日は未確認)と、パネルの応答者の鎖を WKWebView と合わせる作業が要り、半日を超える見込み(推測) |
| 9 | macOS 通知 | 【仮定】B: `UNUserNotificationCenter` を直接呼ぶ(`objc2-user-notifications`。objc2 0.6.5 系)。既定は OFF、設定画面の 1 項目。順番は最後(T57f) | A の `tauri-plugin-notification` は JS 側の権限とプラグインの依存を引き込む。B は既存の objc2 系(ADR-009)と同じ作り。どちらも新しい依存なので版と公開日を着手時に確かめる。実機の許可の出方は署名済みの `.app` でしか見られない |
| 10 | 絞り込みの範囲 | 【仮定】B: 読込済みのフォルダだけ | 索引を作らないので Rust の変更が要らず、10 万ファイルでの索引の時間(NFR-005)を気にしなくてよい。足りなければあとで A に広げられる |
| 12 | エージェントが出す通知の種類と `TERM_PROGRAM` | 【仮定】`TERM_PROGRAM` はいまの値のまま(ARCH §8 の表は `Arin`。実装の値は未確認)。BEL・OSC 9・OSC 777 の全部をアテンションにする(既に検出は全部ある) | 検出側を広く取ってあるので、エージェントがどれを出しても印は付く。Claude Code・Codex が実際に何を出すかは未確認で、T57a のあとに本人が実機で見る(T62 の確認項目に入れる) |

記録先: T55a で ADR-024(M6 の決定)に書き、ARCH §15.3 の各行に「決定(【仮定】)」を足す。

---

## 4. タスクの一覧(実装の順)

順番の方針: 画面だけで済むもの → Rust の小さな追加 → 写しの形を変えるもの → 新しい依存・境界の規則に触れるもの。同時に動かすのは 1 件(重い処理は 1 つずつ。ビルドとテストを並行に回さない)。

| 順 | ID | 名前 | FR | 規模 | 注意 |
| -- | -- | ---- | -- | ---- | ---- |
| 0 | T55a | M6 の決定の記録(ADR-024)と PROGRESS の行の追加 | — | 小 | 文書だけ |
| 1 | T57a | カードのアテンションの印とタブのバッジ | FR-045 | 小 | 画面だけ |
| 2 | T59d | 複数の項目のパスをまとめてコピー(改行区切り) | FR-033 | 小 | クリップボードに書く(既存の口) |
| 3 | T58a | プロジェクトの表示名の変更 | FR-005 | 小〜中 | |
| 4 | T57b | 実行中の印(見回りで前面を調べる) | FR-012 | 中 | 写しの形が変わる |
| 5 | T57e | ブランチ名の表示(`.git/HEAD` を読むだけ) | FR-011 | 中 | 読み取りだけ。git を実行しない |
| 6 | T59a | 展開状態の保存と復元 | FR-020 | 中 | `state.json` のキーの追加 |
| 7 | T59b | 最近変わった項目の目印(30 秒) | FR-038 | 中 | `tree-changed` の形が変わる |
| 8 | T57c | タブ名に前面のプロセス名を出す | FR-046 | 中 | 写しの形が変わる |
| 9 | T57d | タブ名を手で変える | FR-046 | 小〜中 | |
| 10 | T58b | ⌘1〜9 でプロジェクトを選ぶ(タブ表示) | FR-006 | 小 | 【要確認】1 が先 |
| 11 | T59c | ファイル名の絞り込み(読込済みだけ) | FR-021 | 中 | 画面だけ |
| 12 | T59e | 複製 | FR-034 | 中 | **書き込みの経路の追加**(上書きしない・ゴミ箱以外で消さない規則を守る) |
| 13 | T61b | URL の ⌘クリックでブラウザで開く | FR-047 | 中 | **境界の規則**: ブラウザを開くのは Releases のページだけ、という規則を変える(ADR が要る) |
| 14 | T61a | ⌘F のスクロールバック内の検索 | FR-047 | 中 | **新しい依存** `@xterm/addon-search` |
| 15 | T56a | 設定ファイルでターミナルのフォントの種類 | FR-049 | 中 | 【要確認】2(置き場所) |
| 16 | T56b | ターミナルの配色をライト・ダークに追従 | FR-049・062 | 中 | 【要確認】3 が先 |
| 17 | T60a | Finder からツリーへ落としてコピー | FR-031 | 中〜大 | **境界の規則**: 外から来た絶対パスを画面に渡さない |
| 18 | T59f | このアプリケーションで開く | FR-034 | 中〜大 | 推測: `objc2-app-kit` の機能の追加(**依存の変更**) |
| 19 | T57f | macOS 通知(設定で ON のときだけ) | FR-045 | 中 | **新しい依存**。署名済みの `.app` でしか確かめられない |
| 20 | T62a | 合否一覧に残った小さな問題の修正(§6.2 の一部) | — | 小 | |
| 21 | T62 | M6 の完了確認と最終ゲート(人間) | 全部 | — | |

---

## 5. タスクの詳細

共通: Rust の型を変えたら `npm run gen:types`。写しの形を変えたら `e2e/fixtures/tauriMock.ts` の写しの作り方を合わせる。起動時の呼び出しを足したら `e2e/app-shell.spec.ts` の完全一致を合わせる(`docs/development-patterns.md` §5)。`docs/data-model.md`・`docs/architecture.md`・`docs/development-patterns.md` は各タスクで最小の差分を足す。

### T55a — M6 の決定の記録と PROGRESS の行の追加

- 目的: §3 の決定を ADR-024 に記録し、ARCH §15.3 と PROGRESS §2 に反映する
- 変更: `output/design/ADR_024_m6-decisions.md`(新規)、`ADR_INDEX.md`、`ARCH_multi-terminal.md` §15.3、`output/tasks/PROGRESS.md`(T55a〜T62a の行を**追加**。既存の行は消さない)
- 受け入れ: ADR に #5・#6・#8・#9・#10・#12 の決定と【仮定】と代替案がある。PROGRESS に本計画の行がある
- テスト: なし(文書)。依存: なし

### T57a — カードのアテンションの印とタブのバッジ

- 目的: 写しの `attention` をカードとタブに出す(AC-M07)
- 対象: FR-045(1・2 項目)
- 変更: `src/state/selectors.ts`(プロジェクトごとに「どれかのターミナルに印がある」を導く)、`src/ui/projects/ProjectCard.tsx`(`.attention-dot` を名前の後ろに)、`src/ui/terminals/TabBar.tsx`(タブにバッジ)、`src/ui/design/tokens.css` は既存の `.attention-dot` を使う
- 受け入れ:
  - B を表示中に A のタブの `attention` が真の写しを流すと、A のカードに `data-testid="card-attention"`、そのタブに `data-testid="tab-attention"` が出る
  - A を選んだ写し(`attention` が偽)を流すと両方消える
  - 印には読み上げの名前がある(色だけに頼らない。FR-061)
- テスト: Vitest(selectors のプロジェクト単位の導出)。Playwright(`emitEvent` で写しを流し、カードとタブの印の出入り。新しい spec か `e2e/tiles-*.spec.ts` の隣)
- 依存: なし
- 実機でしか見られない点: 本物の `printf '\a'` で付き、切り替えで消えること。Claude Code・Codex の入力待ちで付くか(§3 #12)

### T59d — 複数の項目のパスをまとめてコピー

- 目的: 複数選択のときに「相対パス・絶対パスをコピー」を効かせ、改行区切りで入れる
- 対象: FR-033(2 項目)
- 変更: `crates/arin-core/src/paths/format.rs`(複数のパスを `\n` でつなぐ純粋関数)、`src-tauri/src/commands/desktop.rs`(`copy_entry_path` の引数を `paths: Vec<RelPath>` に替えるか、`copy_entry_paths` を足す)、`src/logic/menu/treeMenu.ts`(複数のときにコピーを有効に)、`src/state/actions.ts`(`selectors.multiSelectionPaths` を渡す)
- 受け入れ: `a.ts`・`b/c.ts` を選んで相対パスをコピーすると、クリップボードの文字列が `a.ts\nb/c.ts`(選択の表示順)。絶対パスも同じ。1 件のときは今までと同じ
- テスト: cargo test(つなぎ方、空の配列はエラー、末尾に改行を付けない)。`src-tauri/tests/` の結合テスト(偽のペーストボード)。Vitest(メニューの有効・無効)。Playwright(呼び出しの引数の記録)
- 依存: なし
- 実機: 本物のクリップボードの中身

### T58a — プロジェクトの表示名の変更

- 目的: カードの右クリックの「名前を変更…」で表示名を変える。空にするとフォルダ名に戻る
- 対象: FR-005(2 項目)
- 変更: `crates/arin-core/src/project/store.rs`・`workspace/projects.rs`(`rename_project`。前後の空白を除く・長さの上限・制御文字を拒む)、`src-tauri/src/sessions.rs`・`commands/project.rs`(コマンド)、`src/logic/menu/cardMenu.ts`、`src/ui/projects/ProjectCard.tsx`(ツリーの `InlineNameInput` にならった入力欄)、`src/ipc/`
- 受け入れ: 名前を「お仕事」にするとカードの名前が変わり、`state.json` の `customName` が「お仕事」、ルートのフォルダ名は変わらない。再起動後も同じ。空にすると `customName` が `null` になりフォルダ名に戻る。Esc で取り消すと何も呼ばない
- テスト: cargo test(規則と保存の往復)。結合テスト(コマンド → 写し)。Vitest(メニューの項目)。Playwright(入力・確定・取り消し、IME の確定の Enter で確定しないこと)
- 依存: なし
- 実機: 日本語入力の変換の確定

### T57b — 実行中の印

- 目的: 前面がシェル以外のターミナルを 1 秒ごとに調べ、写しに載せ、カードに印を出す
- 対象: FR-012
- 変更: `src-tauri/src/patrol.rs` か新しい見回り(前面の調査は `Workspace` のロックの外で、`SessionRegistry` の `try_with` を使う。既存の `running_terminals` と同じ読み方)、`crates/arin-core/src/workspace/`(ターミナルごとの `running` の表示値。保存しない。変わったときだけ `notify`)、`TerminalTabSnapshot` に `running: boolean`、`src/state/selectors.ts`、`ProjectCard.tsx`
- 受け入れ: 偽の PTY の `foreground` が `Other` になってから 1 回の見回りで写しの `running` が真になり、カードに印が出る。`Shell` に戻ると消える。変わらない見回りでは写しを送らない
- テスト: cargo test(表示値の変化と送るかどうか)。`src-tauri/tests/`(偽の PTY で `tick` を直接呼ぶ。`harness = false` の作法)。Playwright(写しを流してカードの印)
- 依存: なし(T57a と同じ部品を触るので T57a のあと)
- 実機: `sleep 10` で付いて消えるか。9 枚でも CPU が上がらないか(`npm run perf` で記録)
- リスク: 書き込みが止まったターミナルはロックが取れず「分からない」になる(既存と同じ扱いで、印を変えない)

### T57e — ブランチ名

- 目的: ルートの `.git` を読み、カードにブランチ名を出す。git のコマンドは実行しない
- 対象: FR-011
- 変更: `crates/arin-core/src/ports/` に `GitInfoPort`(ARCH §5.3 の名前)、`crates/arin-core/src/` に HEAD の解釈(`ref: refs/heads/<名前>`・切り離した HEAD は短いハッシュか出さない)、`crates/arin-platform/src/` に読む実装(`.git` がフォルダならその `HEAD`、ファイルなら `gitdir:` の先の `HEAD`=worktree)、見回りで読み直す(T57b と同じスレッド)、`ProjectCardSnapshot` に `branch: string | null`、`ProjectCard.tsx`(名前の後ろに淡く。テキストとして差し込む)
- 受け入れ: 一時フォルダに `.git/HEAD` を置くとブランチ名が出る。`gitdir:` のファイルでも出る。`.git` が無いと `null`。読むだけで `.git` の中の mtime が変わらない
- テスト: cargo test(HEAD の解釈。長すぎる名前・制御文字・壊れた中身)。`crates/arin-platform/tests/`(一時フォルダの実ファイル)。Playwright(写しで表示と非表示)
- 依存: T57b(見回りの置き場所をそろえる)
- 実機: 本物のリポジトリと worktree、`git switch` のあと 1〜2 秒で替わるか
- 境界: ファイルを読むだけ。`std::process` で git を呼ばない(`arin-core` は `std::fs` を使わないので、読みは `arin-platform`)

### T59a — 展開状態の保存と復元

- 目的: プロジェクトごとの展開中のフォルダを `state.json` の `projects[].tree.expanded` に保存し、起動時に戻す
- 対象: FR-020(2 項目)
- 変更: `crates/arin-core/src/project/store.rs`(`TreePrefs` に `expanded: Vec<RelPath>`。形が違えば既定にする今の作法、件数の上限)、`persistence/codec.rs`、コマンド `set_tree_expanded`、`ProjectCardSnapshot` か専用の取得で画面に渡す、`src/state/treeStore.ts`(変更から少し待って送る。ARCH §6.2 の記述どおり。`src/logic/coalesce.ts` を使う)、起動時に保存値の順に読み込み、無くなったフォルダは黙って外す
- 受け入れ: `src`・`src/a` を開いて再起動すると同じく開いている。外で `src/a` を消してから起動すると `src` だけ開き、エラーを出さない。M2 の形の `state.json`(`tree` 無し)を読める
- テスト: cargo test(往復・上限・壊れた値)。Vitest(送るまとめ・起動時の復元の順)。Playwright(写しから復元)
- 依存: なし
- 実機: 大きなリポジトリで起動が遅くならないか

### T59b — 最近変わった項目の目印

- 目的: 外から変わった項目に目印を付け、30 秒で消す。折りたたんだフォルダの中の変更はそのフォルダに付ける
- 対象: FR-038(2 項目)
- 変更: `crates/arin-core/src/tree/changes.rs`(`ChangeBatch` に変わった項目のパスを足す。上限を超えたら付けない)、`TreeChange` に `paths`、`src/logic/tree/`(目印の表。時計を注入。見えている祖先へ付け替える純粋関数)、`src/ui/tree/TreeRow.tsx`(印。動きを減らす設定では薄れる動きを止める)
- 受け入れ: `src` を開いた状態で `src/b.ts` の変更が届くと `b.ts` に目印、偽の時計で 30 秒進めると消える。`src` を閉じていれば `src` に付く。全部読み直しの印では付けない
- テスト: cargo test(パスの集め方と上限)。Vitest(偽の時計)。Playwright(`emitEvent` で `tree-changed`)
- 依存: なし(T59a とファイルが重なるので逐次)
- 【要確認】4: アプリ自身の操作(名称変更・ドロップ)にも付けるか。【仮定】付ける(区別すると Rust で自分の操作を覚える仕組みが要る)

### T57c — タブ名に前面のプロセス名

- 目的: 前面がシェル以外のとき、タブ名をそのプロセス名にする(手で付けた名前があればそれが先)
- 対象: FR-046(1 項目)
- 変更: `crates/arin-core/src/ports/pty.rs`(`foreground` に名前を足すか別の口)、`crates/arin-platform/src/pty/native.rs`(前面のグループの先頭の pid から名前を取る。`libc` の `proc_name` を想定。**libc が macOS でこの関数を出しているかは未確認**)、`TerminalTabSnapshot` に `processName: string | null`、`TabBar.tsx`・`TileTitleBar.tsx`
- 受け入れ: 偽の PTY が名前 `vim` を返すとタブ名が `vim`、シェルに戻ると「ターミナル N」。名前の制御文字は除く
- テスト: cargo test、`crates/arin-platform/tests/pty.rs`(実 PTY で `sleep` を前面にして名前が `sleep`。直列・上限時間つき)、Playwright
- 依存: T57b(同じ見回りに載せる)
- 実機: Claude Code は `node` と出る見込み(推測)。それで役に立つかは本人の判断

### T57d — タブ名を手で変える

- 目的: タブの右クリックとダブルクリックで名前を変える。保存しない(タブ自体を保存しないため)
- 対象: FR-046(2 項目)
- 変更: `crates/arin-core/src/workspace/terminals.rs`(`rename_terminal`。空なら自動の名前に戻す)、コマンド、`src/logic/menu/tabMenu.ts`、`TabBar.tsx`(入力欄)
- 受け入れ: 名前を付けるとタブとタイルのタイトルと終了の確認の一覧(`RunningTerminal.label`)が同じ名前になる。空で自動に戻る
- テスト: cargo test、Vitest、Playwright
- 依存: T57c
- 実機: ダブルクリックがタブの並べ替えのドラッグ(ADR-019)とぶつからないか

### T58b — ⌘1〜9 でプロジェクトを選ぶ

- 目的: 【要確認】1 の推奨(A)どおり、タブ表示では N 番目のプロジェクト、タイル表示ではいまのとおり N 番目のタイル
- 対象: FR-006
- 変更: `src-tauri/src/menu.rs`(`view.focus-tile-N` の受けで表示モードを見て振り分ける)、`crates/arin-core/src/workspace/`(N 番目のプロジェクトを選ぶ。無ければ何もしない)、メニューの項目名(「N 番目のタイル/プロジェクト」)
- 受け入れ: タブ表示で ⌘2 → 2 番目のカードが選ばれる。3 件しか無いときの ⌘5 は何もしない。タイル表示の動き(AC-G06)は変わらない
- テスト: cargo test、`src-tauri/tests/`(メニューの処理)。E2E はキーが Rust で受けられるので対象外
- 依存: 【要確認】1
- 実機: 実際のキー(US と JIS)

### T59c — ファイル名の絞り込み

- 目的: ツリーのヘッダの入力欄で、読込済みのフォルダの中を名前で絞り込む(§3 #10 の B)
- 対象: FR-021
- 変更: `src/logic/tree/`(一致する項目とその祖先だけを残す純粋関数。大文字小文字を区別しない)、`src/state/treeStore.ts`(プロジェクトごとの絞り込みの文字列。保存しない)、`src/ui/tree/TreeHeader.tsx`・`FileTreeView.tsx`
- 受け入れ: `ts` と打つと名前に `ts` を含む項目と祖先だけが残る。消すと元に戻る。未読込のフォルダの中は対象にしないことが入力欄の近くで分かる。仮想スクロールの行の数が合う
- テスト: Vitest(純粋関数。日本語の名前、NFC と NFD)。Playwright
- 依存: なし
- 【要確認】6: 入力欄に移るキー(⌘F はターミナルの検索に使う。【仮定】キー無し、またはツリーにフォーカスがあるときだけ ⌘F)

### T59e — 複製

- 目的: 「複製」で同じフォルダに `名前 のコピー.拡張子` を作る(Finder の慣習。重なれば番号を足す)
- 対象: FR-034(2 項目)
- 変更: `crates/arin-core/src/fileops/`(既存の `unique.rs` の重ならない名前と、コピーの手順を使う)、コマンド `duplicate_entry`、`src/logic/menu/treeMenu.ts`(ルートは無効)
- 受け入れ: `a.ts` の複製で `a のコピー.ts` ができる。もう一度で `a のコピー 2.ts`。既存のファイルは上書きしない(`RENAME_EXCL` か既存のコピーの経路)。ルートは選べない
- テスト: cargo test(名前の規則)。`crates/arin-platform/tests/`(実パスの一時フォルダ)。結合テスト。Playwright
- 依存: なし
- 境界: **書き込みの経路**。既存の `copy_entry` と同じ口を使い、新しい削除・上書きの経路を作らない
- 【要確認】7: 名前の付け方(「のコピー」か ` copy`)

### T61b — URL の ⌘クリック

- 目的: xterm.js のリンク(推奨は追加の依存なしで `registerLinkProvider`、または `@xterm/addon-web-links`)で `http`・`https` の URL を見つけ、⌘クリックで既定のブラウザで開く
- 対象: FR-047(2 項目)
- 変更: `src/terminal/xterm/`(リンクの検出。⌘ を押したときだけ開く)、`src/terminal/engine.ts`(リンクを開く要求を外へ出す口)、`src/ipc/`、`src-tauri/src/commands/desktop.rs`(`open_url`。Rust が URL を解析し、スキームが `http`・`https` で、制御文字・空白を含まないものだけを `DesktopPort` で開く)、`scripts/` の境界検査
- 受け入れ: `https://example.com/a?b=c` を ⌘クリックで `open_url` が 1 回呼ばれる。⌘ 無しのクリックでは呼ばない。`file:`・`javascript:` は Rust が拒む
- テスト: Vitest(URL の検出の純粋関数を `src/logic/` に置く)。cargo test(URL の検査)。Playwright(呼び出しの記録)
- 依存: なし
- **境界の規則に触れる**: `docs/development-patterns.md` §1「ブラウザで開くのは `DesktopPort::open_release_page` で、Releases のページの下だけ」を変える。アプリ自身の通信ではない(ブラウザが開く)が、ADR(ADR-018 の追記か新しい ADR)と本人の了承が要る(【要確認】8)

### T61a — ⌘F の検索

- 目的: 表示中のターミナルのスクロールバックを検索する帯(次へ・前へ・閉じる)
- 対象: FR-047(1 項目)
- 変更: `package.json`(**新しい依存** `@xterm/addon-search`。xterm 6.0.0 に合う版を選び、公開から 2 週間以上のものに固定。`npm run licenses` で `THIRD_PARTY_LICENSES.md` を作り直す)、`src/terminal/xterm/`、`src/terminal/engine.ts`(検索の口)、ショートカットの表(`crates/arin-core/src/shortcuts/table.rs` に `terminal.find` = `Cmd+F`、生成物と `defaultShortcuts.ts` と `scripts/default-shortcuts.test.mjs`)、`src/ui/terminals/`(帯)
- 受け入れ: ⌘F で帯が開き、語を打つと一致が強調され、Enter で次へ・⇧Enter で前へ。Esc で閉じてターミナルにフォーカスが戻る。エディタを出しているときは CodeMirror の検索(既存)が先
- テスト: Vitest(`fakeTerminalEngine` に検索の口)。Playwright(出力を流してから検索)
- 依存: なし(T61b と同じフォルダなので逐次)
- 実機: 日本語の語、全角の幅、タイル表示のどのタイルに効くか

### T56a — ターミナルのフォントの種類

- 目的: フォントの種類を指定できるようにし、ターミナルとエディタの本文に効かせる
- 対象: FR-049(1 項目の一部)
- 変更(【要確認】2 の推奨 A=設定ファイルのとき): `crates/arin-core/src/settings/mod.rs`(`[terminal]` の節と `font_family` の検査。文字列の長さの上限・制御文字の拒否)、`src-tauri/src/settings.rs`(読み直しで画面へ)、`src/terminal/xterm/XtermEngine.ts`(`fontFamily` を当て、寸法を合わせ直す。文字の大きさと同じ作法)、見本の `sample_settings_toml`、`e2e/settings.spec.ts`
- 受け入れ: `[terminal] font_family = "Menlo"` を保存すると全ターミナルに当たり、行・桁が合わせ直される。無いフォント名は xterm.js の既定に落ちる(知らせを出すかは実機を見て決める)。節が表でなければ知らせ
- テスト: cargo test(検査)。`src-tauri/tests/settings_watch.rs`(偽の監視)。Vitest(`TerminalManager` の当て方)。Playwright
- 依存: 【要確認】2
- 実機: 等幅でないフォントの崩れ、全角の幅

### T56b — ターミナルの配色をライト・ダークに追従

- 目的: 【要確認】3 で「追従する」となったときだけ。ライトでは明るい地と暗い文字の配色にする
- 対象: FR-049(2 項目)、FR-062
- 変更: `src/ui/design/tokens.css`(`--color-terminal-bg` をライト用に)、`src/logic/appearance/translucency.ts`、`src/terminal/xterm/XtermEngine.ts`(テーマの前景・カーソル・選択・ANSI 16 色。外観の変化で当て直す。画面の CSS・JS でテーマを判定しない規則(ADR-016)との兼ね合いを ADR に書く)
- 受け入れ: 外観がライトのとき前景と地のコントラスト比が 4.5 以上(色の値の純粋関数のテスト)。ダークは今と同じ見た目
- テスト: Vitest、Playwright の画像(`emulateMedia({ colorScheme })`)
- 依存: 【要確認】3
- 実機: Claude Code の配色(TUI は 256 色・truecolor を自分で塗るので、ライトでは読みにくくなりうる。推測)

### T60a — Finder からツリーへ落としてコピー

- 目的: Finder から落とした項目を、落とした位置のフォルダへコピーする(§3 #6 の B。⌘ でも移動しない)
- 対象: FR-031(1 項目)
- 変更: `src-tauri/src/lifecycle.rs`(`DragDrop` の `Over` と `Drop` の位置を見る。落とした絶対パスは Rust が預かり、画面には番号・位置・件数だけを送る)、`src/ui/tree/`(位置からフォルダを決める。既存の `dropZones.ts` の流儀)、コマンド `accept_external_drop(token, projectId, folder)`、`crates/arin-core/src/fileops/`(外からのコピー。衝突は既存の 3 択)、カード・タブの上ならいまの「フォルダの登録」のまま
- 受け入れ: ツリーの `src` の行の上に落とすと `src` へコピーされ、元は残る。同じ名前があれば 3 択の確認。ツリーの外ではいまどおりフォルダの登録。画面のどの引数にも絶対パスが無い
- テスト: cargo test(手順)。`src-tauri/tests/`(偽のファイルシステム)。Playwright(イベントを流す)
- 依存: なし(T59 の各タスクと `src/ui/tree/` が重なるので最後のほう)
- **境界の規則**: 「画面から絶対パスを受け取らない・返さない」を守る作り。外のファイルを読む新しい経路なので ADR に書く
- 実機: Tauri の `DragDrop` の位置が WKWebView の座標と合うか(未確認)、⌘ を押したときの見た目のカーソル

### T59f — このアプリケーションで開く

- 目的: サブメニューにそのファイルを開けるアプリを並べ、選んだアプリで開く
- 対象: FR-034(1 項目)
- 変更: `crates/arin-core/src/ports/desktop.rs`(一覧と開く口)、`crates/arin-platform/src/desktop/workspace.rs`(`NSWorkspace` の `URLsForApplicationsToOpenURL:` と `openURLs:withApplicationAtURL:…`。**`objc2-app-kit` の機能フラグを足す見込みで、依存の変更になる。未確認**)、画面にはアプリの名前と ID(番号)だけを渡し、パスを渡さない
- 受け入れ: 偽の `DesktopPort` が 3 つ返すとサブメニューに 3 つ並び、選ぶと番号つきで呼ぶ。実行の権限があるファイル・ルートは今の「開く」と同じ規則で薄くする
- テスト: cargo test、結合テスト(偽の `DesktopPort`)、Vitest(メニュー)、Playwright
- 依存: T59e(同じメニュー)
- 実機: 一覧の中身と並び、アイコン(出さない【仮定】)

### T57f — macOS 通知

- 目的: 設定で ON のとき、アテンションが立った契機で通知を 1 回出す(既定 OFF)
- 対象: FR-045(3 項目)
- 変更: `crates/arin-core/src/ports/`(`NotificationPort`。ARCH §7.1 の 4)、`crates/arin-platform/`(**新しい依存**。§3 #9 の B)、`state.json` の `ui.notifications` と設定画面の 1 項目、通知の本文は「プロジェクト名: タブ名」だけ(OSC の本文は出さない【仮定】)
- 受け入れ: ON のとき、偽の `NotificationPort` がアテンションの立った回数だけ呼ばれる。OFF・ウィンドウが前面で見ているときは呼ばない。続けて来ても間隔をあける
- テスト: cargo test、結合テスト(偽のポート)
- 依存: T57a、【要確認】9
- 実機: 署名済みの `.app` での許可の確認の出方(未署名・ad-hoc では出ない可能性。推測)

### T62a — 合否一覧の小さな問題の修正

- 目的: §6.2 の「M6 で一緒に直す」の印を付けたものをまとめて直す
- 受け入れ: 各項目のテストを足して合格。`docs/development-patterns.md` §6 の表を直す
- 依存: なし(どのタイミングで挟んでもよい。半日を超えたら分ける)

### T62 — M6 の完了確認と最終ゲート(人間)

- 元の計画どおり(合否一覧 `output/reports/test/M6_acceptance.md`、NFR-001〜003 の計測、レビュー 2 種、本人の確認)
- 本人の確認に足すもの: Claude Code・Codex の入力待ちでカードとタブに印が付くか(§3 #12)、ライト・ダークのコントラスト(FR-062)、実行中の印とブランチ名の更新の遅れ

---

## 6. 見送りの候補

### 6.1 機能

| 候補 | FR | 理由 | 勧め |
| ---- | -- | ---- | ---- |
| ツリーから Finder・他アプリへのドラッグ | FR-031 後半 | macOS のドラッグを Rust から始める必要があり(`NSDraggingSession`。WKWebView の上の pointer の自前のドラッグからの切り替え)、ADR-007・019・022・023 の作りに手を入れる。半日を超え、実機でしか確かめられない | **見送りを勧める**。代わりに既存の「Finder で表示」と、⌘C でファイルをクリップボードに載せる(M3 で実装済み)で渡せる |
| 取り消し ⌘Z | FR-032 | ゴミ箱から戻すには入れた先の場所を覚える必要があり、外の変更と競合したときの規則(戻す先が埋まっている等)を決めないと「上書きしない」規則と衝突する。⌘Z はエディタ・ターミナル・ツリーで受け口が分かれる | **見送りを勧める**。どうしても要るなら「名称変更と移動だけ、直前の 1 回、ツリーにフォーカスがあるとき」に絞った版(1 日程度。推測)を本人に提案する |
| Quick Look | FR-018 | 新しいクレートと、パネルの応答者の鎖を WKWebView と合わせる検証が要る。`qlmanage` は挙動が違う | **見送りを勧める**(Should の一部で、「開く」で代わりになる) |
| macOS 通知 | FR-045 3 項目 | 新しい依存。署名済みでしか確かめられない | 見送らないが最後に回す(T57f)。本人が不要と言えば外す |
| このアプリケーションで開く | FR-034 1 項目 | 依存の変更の見込み | 見送らないが後ろに回す(T59f) |

### 6.2 合否一覧に残っている問題(M6 で一緒に直すとよいもの)

- 【T62a】IME の変換中の ⌘S で保存が走る(`M4.8_acceptance.md`。`isComposing` を見る。小)
- 【T62a】ルートの読み込みが失敗したとき「読み込み中…」が残る(`M3_acceptance.md`。小)
- 【T62a】使われなくなった `terminal::TerminalSnapshot` と `LaunchOptions::terminal_count()`(`M2_acceptance.md`。小)
- 【T62a】BOM 付きの `settings.toml` を読めるかのテスト(`M4.5_acceptance.md`。未確認。小)
- 【T62a】`e2e/settings.spec.ts` の偽の知らせの文を実アプリの文にそろえる(`M4.5_acceptance.md`。小)
- 【T62a】`settings_watch.rs` のテストが本物の `MacDesktop` を渡している(`M4.5_acceptance.md`。テストの作法。小)
- 【T62a】タブの「+」の読み上げのキー(`Meta+T`)の直書き(`M3_acceptance.md`。M4.5 で直ったかは未確認)
- 【別タスクに】NFR-005 の並べ替え(比べる前に小文字の鍵を作る。`M3_acceptance.md`。T59c と同じ辺りを触るので、その前後で)
- 【別タスクに】書き込みが止まったタブを閉じるとシェルが残る(`M2_acceptance.md`。PTY のロックの外から終わらせる口。中)
- 本人の判断が要るもの(直さない): FR-060 の「着色」の読み方(`M4_acceptance.md`)、Dock の「終了」で確認が出ない(`M2_acceptance.md`)、F キーの書式(`M4.5_acceptance.md`。のちに F1〜F12 を足したと `docs/development-patterns.md` §2 にあるので解決済みの見込み)

---

## 7. 【要確認】の一覧

| # | 項目 | 選択肢 | 推奨 |
| - | ---- | ------ | ---- |
| 1 | ⌘1〜9 の意味(FR-006 と ADR-014 の衝突) | A: タブ表示はプロジェクト、タイル表示はタイル / B: タイルのまま、プロジェクトは ⌃1〜9 など別のキー / C: FR-006 を取り下げる | A(タブ表示では今は何もしないので、壊すものが無い) |
| 2 | フォントの種類の置き場所 | A: `settings.toml` の `[terminal]` / B: 設定画面と `state.json`(ADR-013 と同じ) | A(自由な文字列で、めったに変えない。設定画面に一覧を作ると N5 に近づく) |
| 3 | ターミナルの配色をライトに追従させるか | A: させる(T56b)/ B: ターミナルは常に暗い地のまま、FR-049 の 2 項目は「アプリの外観が追従」で満たすと読む | B(Claude Code などの TUI は暗い地を前提に塗ることが多い。推測)。本人の好み |
| 4 | 目印(FR-038)をアプリ自身の操作にも付けるか | A: 付ける / B: 外からだけ | A |
| 5 | Finder からの ⌘ドロップ(§3 #6) | A: 移動を許す / B: コピーだけ(PRD の AC を直す) | B |
| 6 | 絞り込みの入力欄に移るキー | A: キー無し / B: ツリーにフォーカスがあるときの ⌘F / C: 別のキー | B(ターミナルの検索と受け口で分ける)。実機で衝突しないか要確認 |
| 7 | 複製の名前 | A: `a のコピー.ts`(Finder の日本語) / B: `a copy.ts` | A |
| 8 | URL を開く経路を足してよいか(ブラウザを開くのは Releases だけ、の規則の変更) | A: `http`・`https` だけ足す / B: FR-047 の URL を見送る | A |
| 9 | macOS 通知は要るか | A: 作る(既定 OFF) / B: 見送る | 本人の使い方次第(T57a のカードの印で足りるなら B) |

---

## 8. テスト戦略と検証コマンド

- 各タスクの着手前: `npm run app && npm run smoke`(Rust を変えるタスク)。重い処理は 1 つずつ回す(ビルド・テスト・E2E を並行に動かさない)
- 各タスクの完了時に、この順で 1 つずつ:
  1. `npm run gen:types`(Rust の型を変えたとき)
  2. `npm run lint`(tsc・biome・clippy・fmt・境界検査)
  3. `npm test`(vitest・cargo test・node --test)
  4. `npm run e2e`(`npm run dev` を止めてから。1420 番を使う)
  5. `npm run test:coverage`(`src/logic` と `arin-core` の行 80%。規則を足したタスク)
  6. 依存を変えたタスク(T61a・T57f・T59f): `npm run licenses` → `npm run licenses:check`。`Cargo.lock` に objc2 系の版が 2 つ載っていないかを確かめる(ADR-009)
- 種類ごとの置き場所:
  - 純粋な規則: `crates/arin-core`(cargo test)と `src/logic`(Vitest)。時間は偽の時計
  - OS の入出力: `crates/arin-platform/tests/`(一時フォルダを `canonicalize` した実パス。実 PTY は直列・上限時間つき)
  - コマンドと写し: `src-tauri/tests/`(`harness = false`。`[[test]]` を足す)
  - 画面: Playwright(`e2e/fixtures/tauriMock.ts` で写しとイベントを流す。製品のソースに差し込み口を置かない)
  - 実機だけ: キー(US と JIS)、通知、本物のクリップボード、Finder とのドロップ、実際のエージェントの通知 → T62 の本人の確認
- 性能: T57b・T57c・T57e は見回りを足すので、`npm run perf` で 9 枚の記録を前後で比べる(合否にしない)
