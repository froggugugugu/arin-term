# セキュリティレビュー: feat/m6-polish(M6 で足した入口と経路)

## 免責事項

本レポートは自動化ツールおよび静的なコード読解に基づく参考情報であり、セキュリティ専門家によるペネトレーションテストの代替ではない。重要なシステムでは必ず専門家のレビューを受けること。

## スキャン概要

| 項目 | 内容 |
| ---- | ---- |
| 対象 | ブランチ `feat/m6-polish` で足した機能(git の HEAD の読み取り、前面のプロセス名、複製、新しい Tauri コマンド 6 つ、`state.json` の新しいキー、`tree-changed` の `paths`、ツリーの絞り込み) |
| 方法 | SAST(手作業のコード読解。Claude Code の Read / Grep / Glob ツール)。ソースは変えていない |
| 実施日 | 2026-12-19 |
| 実施しなかったもの | SCA(`npm audit` / `cargo audit`)・DAST・gitleaks・semgrep(この役割には Bash が無く実行できない)。git の差分(`git diff main...`)も取れないため、「M6 で足した」の判定はファイルの注記(T57〜T59 などの計画番号)によった |
| 使ったツールの版 | Claude Code 組み込みの Read / Grep / Glob(版の表示なし)。外部のスキャンツールは使っていない |

## エグゼクティブサマリー

| 重大度 | 件数 |
| ------ | ---- |
| CRITICAL | 0 |
| HIGH | 0 |
| MEDIUM | 1 |
| LOW | 3 |
| INFO | 6 |

今回足した書き込みの経路(複製)は、既存のコピーと同じ範囲の検査(`PathScopeGuard`)と、上書きしない書き込み(親を `O_NOFOLLOW_ANY` で開いて fd 相対、`RENAME_EXCL`、`COPYFILE_EXCL | COPYFILE_NOFOLLOW`)を通っている。削除と上書きの経路は増えていない。画面から届く引数は `ProjectId` / `TerminalId` / `RelPath`(絶対パス・`..`・`.`・NUL を受け付けない)と文字列だけで、応答に絶対パスは載らない。画面は外から来た文字列(ブランチ名・プロセス名・ファイル名)を React のテキストとして出しており、HTML としては差し込んでいない。

一番重い指摘は、複数のパスのコピー(`copy_entry_paths`)がファイル名の改行と制御文字をそのままクリップボードに書くこと(MEDIUM)。中身を信頼できないリポジトリでは、ファイル名に埋め込んだコマンドが、貼り付けた先のシェルで実行されうる。

---

## 検出事項

### CRITICAL

スキャン範囲内で検出なし。

### HIGH

スキャン範囲内で検出なし。

### MEDIUM

- [ ] **[MEDIUM]** `crates/arin-core/src/paths/format.rs:94-107`(`paths_text`)、`src-tauri/src/commands/desktop.rs:152-180`(`Desktop::copy_paths`)、`:446-453`(`copy_entry_paths`): ファイル名の改行・制御文字を、エスケープも拒否もせずにクリップボードに書く。
  **CVE/CWE**: CWE-150(エスケープ・メタ文字の不適切な無害化)、CWE-77 に至りうる。OWASP A03。
  **攻め方の筋書き**: 中身を信頼できないリポジトリ(zip などで受け取ったもの)に、名前に `\n` とシェルのコマンドを含むファイルを置く。APFS ではこの名前を作れる。ツリーの表示は HTML の空白の扱いで改行が目立たない。利用者がそのファイルを含めて「パスをコピー」し、bracketed paste を使わない場所に貼り付けると、改行の後ろが別のコマンドとして実行される。macOS 標準の `/bin/bash` 3.2、`sh`、bracketed paste を切った zsh、ほかの端末アプリなどが該当する。複数のパスは区切り自体が `\n` なので、名前の中の改行と区切りの見分けもつかない。
  **影響**: 利用者の権限でのコマンド実行。利用者の操作(コピー → 貼り付け)が 2 段要るので MEDIUM とした。既存の 1 件のコピー(`copy_path`、FR-015)にも同じ性質があり、M6 はこれを複数件に広げた。ターミナルへの挿入(`insertion_text`)はエスケープしたうえで制御文字を拒んでいる(`desktop.rs:241-247`)。クリップボード経路だけ守りが無い。
  **修正案**: (1) `paths_text` / `path_text` で、どれかのパスに制御文字(`char::is_control`。`\n`・`\r`・ESC を含む)か U+2028 / U+2029 があれば `PathFormatError` を返し、何も書かない。画面には「改行などを含む名前はコピーできません」と出す。挿入と同じ規則にそろえる形。(2) あるいは、制御文字を含む名前だけ `$'…'` の形でエスケープして書く(区切りの改行と見分けられるようにする)。(1) が単純でよい。テストは `crates/arin-core` の format のテストに「`a\nb` を含む並びは失敗」を足す。
  **修正難易度**: 低。
  **偽陽性の可能性**: あり(一部)。Arin のターミナルで zsh(bracketed paste が既定で有効)に貼り付ける場合は実行されない見込み。ただし xterm.js 6.0.0 が貼り付けの中の ESC などを取り除くかは未確認。

### LOW

- [ ] **[LOW]** `crates/arin-platform/src/git/mod.rs:43-58`(`git_dir`)、`src-tauri/src/status_patrol.rs:32-49`: worktree の `.git` ファイルの `gitdir:` が指す先を、ルートの外も含めて制限せずに、1 秒ごとに見回りのスレッドで開く。
  **CVE/CWE**: CWE-400(資源の制御されない消費)、CWE-73(ファイル名・パスの外部制御)。
  **攻め方の筋書き**: 信頼できないフォルダの `.git`(ふつうのファイル)に `gitdir: /Volumes/<遅いネットワーク共有>/x` や、File Provider(iCloud Drive など)の中のパスを書く。見回りは毎秒 `<先>/HEAD` を `open` する。応答しない共有や、オンデマンドでダウンロードされるファイルの上では `open` / `read` が戻らず、見回りのスレッドが止まる。同じスレッドがルートへの追従と実行中の印も受け持つので、それらも止まる。本機の `/etc/auto_master` では `/net` が無効(コメントアウト)で、任意のホストへの自動マウントは起きない。ただし利用者がすでにマウントしている共有は辿れる。
  **影響**: 見回りが止まる(ルートへの追従・実行中の印・ブランチ名の更新がされない)。読み取りは `HEAD` という名前のふつうのファイル 1 つ、1024 バイトまで。表示されるのは `ref: refs/heads/` に合う 1 行だけなので、情報の漏れはごく小さい。最後の要素だけ `O_NOFOLLOW` なので、途中のシンボリックリンクは辿る。
  **修正案**: git 自身の検査にならい、`gitdir:` の先に `gitdir` というファイルがあり、その中身が `<ルート>/.git` を指し返しているときだけ使う。加えて、先のパスが `…/.git/worktrees/<名前>` の形であることを確かめる。あわせて、1 回の HEAD の読み取りが一定時間(例: 200 ms)を超えたプロジェクトは、しばらく読まないようにする。もしくは、読み取りを見回りのスレッドとは別の待ってよいスレッドへ移す。
  **修正難易度**: 中。
  **偽陽性の可能性**: あり。実機での停止は未確認(コードからの推定)。

- [ ] **[LOW]** `crates/arin-core/src/terminal/process_name.rs:11-20`(`sanitize_process_name`): 制御文字(Cc)は除くが、書字方向の制御や幅の無い文字(U+200B〜U+200F、U+202A〜U+202E、U+2066〜U+2069、U+FEFF。Cf)は残す。ブランチ名の `is_displayable`(`crates/arin-core/src/git/mod.rs:70-75`)とそろっていない。
  **CVE/CWE**: CWE-451(UI での重要情報の誤表示)。
  **攻め方の筋書き**: リポジトリ内の実行ファイルの名前に U+202E などを入れておき、利用者が実行すると、タブ名が別のコマンドに見える。プロセス名は実行ファイルの名前(32 バイトまで)から来る。
  **影響**: タブ名の見た目の偽装。実行中の印や終了の確認の一覧(`running_terminals` のラベル)が紛らわしくなる。コード実行には至らない。
  **修正案**: `is_displayable` と同じ文字の集合を `sanitize_process_name` でも除く。共通の関数を `arin-core` に 1 つ置き、git とプロセス名の両方から使う。
  **修正難易度**: 低。
  **偽陽性の可能性**: なし。

- [ ] **[LOW]** `crates/arin-core/src/project/store.rs:192-214`(`Project` の `Deserialize`)、`crates/arin-core/src/persistence/codec.rs:486-524`(`tidy`): `state.json` から読んだ `customName` を、入力時の規則(`custom_name_from_input`。制御文字の拒否・100 文字の上限)で検査し直していない。
  **CVE/CWE**: CWE-20(入力の検証の不足)。
  **攻め方の筋書き**: `~/Library/Application Support/Arin/state.json` を書き換えられる者(同じ利用者の権限のプロセス)が、制御文字や数 MB の文字列を表示名に入れる。
  **影響**: カードの表示の乱れ、写し(`AppSnapshot`)が毎回大きくなる。書き換えにはすでに利用者の権限が要るので、影響は限られる。`tree.expanded` は `lenient_expanded` が `RelPath::parse` を通し、200 件まで切り詰めている(問題なし)。
  **修正案**: `tidy` か `ProjectStore::restore` で `custom_name_from_input` を当て、通らない値は `None`(フォルダ名に追従)にする。ファイルは退避しない(ほかのキーの寛容な読み方と同じ)。
  **修正難易度**: 低。
  **偽陽性の可能性**: なし。

### INFO

- [ ] **[INFO]** `crates/arin-core/src/fileops/service.rs:203-227`(`duplicate` の再試行): 写し終えたあとの `RENAME_EXCL` で衝突すると次の番号で写し直す。最大 `MAX_DUPLICATE_NUMBER`(1000)回まで。宛先の名前は `LocalFileSystem::copy_entry` が写す前に stat で調べている(`crates/arin-platform/src/fs/local.rs:177-181`)。重い写し直しが起きるのは、写している最中に、ちょうど次の候補の名前を作られた場合だけになる。
  **CVE/CWE**: CWE-400。 **影響**: 同じフォルダに書ける別のプロセスが狙えば、大きなフォルダを何度も写させられる(作業用フォルダは毎回片付く)。 **修正案**: 衝突による再試行の回数に小さな上限(例: 3 回)を別に設ける。 **修正難易度**: 低。 **偽陽性の可能性**: あり(現実的な悪用は難しい)。

- [ ] **[INFO]** 大きなフォルダの複製には大きさの上限も取り消しも無い。既存のコピー(⌥ ドロップ)と同じ性質で、`COPYFILE_CLONE` により同じ APFS では容量はほぼ増えない。利用者が自分で起こす操作なので、指摘としない。

- [ ] **[INFO]** `src-tauri/src/commands/project.rs:77-85`、`commands/terminal.rs:119-127`、`commands/tree.rs:63-79`: `rename_project` / `rename_terminal` / `get_tree_expanded` / `set_tree_expanded` は同期のコマンドで、Tauri 2 ではメインスレッドで動く。入出力はせず、Workspace のロックだけ取る。`set_tree_expanded` の `Vec<RelPath>` に件数の上限は無いが、並べ替えて 200 件に切り詰める(`project/store.rs:58-67`)。問題は見つけていない。

- [ ] **[INFO]** `crates/arin-platform/src/pty/native.rs:207-223`(`process_name` の unsafe): 受け皿は 64 バイトで、`proc_name` が書くのは `2 * MAXCOMLEN` = 32 バイトまで。0 で初期化し、戻り値は受け皿の長さで切り、最初の NUL で切り、`pid <= 0` を先に弾いている。誤りは見つけていない。番号の使い回しについては、プロセスグループが残っているあいだは同じ番号が別のプロセスに使われないので、別のプロセスの名前を出すおそれは小さい。

- [ ] **[INFO]** `src-tauri/capabilities/default.json`: アプリのコマンドは ACL を持たず、メインウィンドウからは全部呼べる(M5 までと同じ設計)。新しいコマンドもこれに乗る。プラグインの権限は `core:event:allow-listen` / `allow-unlisten` だけで、M6 での拡大は見当たらない。

- [ ] **[INFO]** 依存: `Cargo.toml`(ワークスペース・各 crate)と `package.json` に、新しいパッケージ名は見当たらない。ただし `package.json` の版は `docs/project.md` の表と一部食い違っている(例: mermaid 12.4.1 と表の 12.3.0、`overrides` の dompurify 3.5.1 と表の 3.4.17、zustand 5.1.0 と表の 5.0.16)。これらの版の上げが M6 のブランチで入ったものか、公開から 2 週間の規則を満たすかは未確認(git の差分と公開日を確かめられなかった)。`docs/project.md` の表は、実装タスクで直す必要がある。

---

## 問題が無かった観点(スキャン範囲内で検出なし)

| 観点 | 根拠 |
| ---- | ---- |
| パストラバーサル(複製・展開状態・パスのコピー) | 引数は `RelPath`。`/` で始まるもの・`..`・`.`・空の要素・NUL を `Deserialize` の段階で拒む(`crates/arin-core/src/paths/relative.rs:55-73, 149-154`)。複製は `PathScopeGuard::transfer`(親の実パスがルートの中か)を通る(`fileops/service.rs:187-191`、`fileops/scope.rs:176-193`) |
| シンボリックリンク・検査と操作のあいだの差し替え(複製) | 既存のコピーの口をそのまま使う。親を `O_SEARCH | O_DIRECTORY | O_NOFOLLOW_ANY` で開いて fd 相対で操作し、作業用フォルダから `RENAME_EXCL` で置く(`crates/arin-platform/src/fs/local.rs:66-68, 172-212`)。`COPYFILE_NOFOLLOW | COPYFILE_EXCL`(`:429-438`) |
| 削除・上書きの経路 | 複製は上書き・ゴミ箱・削除を使わない。衝突したら次の番号へ進む(`service.rs:216-225`)。新しい削除の経路は無い |
| FIFO などの読み取りでの停止 | 複製は `refuse_uncopyable` で FIFO・ソケット・デバイスを写さない(`service.rs:193, 722-736`)。HEAD の読み取りは `O_NOFOLLOW | O_NONBLOCK` で開き、ふつうのファイルかを確かめ、上限 + 1 バイトまでしか読まない(`git/mod.rs:61-74`)。`.git` 自体も `symlink_metadata` でリンクを辿らない |
| 外から来るブランチ名 | 1 行の UTF-8、`ref: refs/heads/` の後ろが 255 バイト以下で、制御文字・書字方向の制御を含まないものだけを出す。切り離した HEAD は 16 進のときだけ短縮する(`crates/arin-core/src/git/mod.rs:30-75`) |
| プロセスの起動・外への通信 | git の読み取りもプロセス名の取得も、プロセスを起動しない(`proc_name` と `tcgetpgrp`)。新しい通信の経路は見当たらない(`fetch(` などは本レビューでは grep していない。`npm run lint` の境界検査が受け持つ。本レビューとしては未確認) |
| 画面への差し込み(XSS) | `src/` に `innerHTML`・`dangerouslySetInnerHTML`・`insertAdjacentHTML`・`new RegExp`・`eval(`・`new Function` は無い(grep。コメント 1 か所だけ)。ブランチ名(`src/ui/projects/ProjectCard.tsx:109-111`)、ツリーの名前と最近変わった印(`src/ui/tree/TreeRow.tsx:87, 116, 119-126`)は、どれも React のテキストか属性として出している |
| `tree-changed` の `paths` | ルートの外・相対・`..`・`.`・UTF-8 でない名前を捨て、ルート基準の `RelPath` にしてから送る。絶対パスは送らない。上限は 500 件で、超えたら付けない(`crates/arin-core/src/tree/changes.rs:77-135`) |
| 絞り込みの入力(ReDoS) | 正規表現は使わず、`normalize("NFC").toLowerCase().includes()` で比べる。1 回の線形の走査(`src/logic/tree/treeFilter.ts:12-45`)。入力は Rust に送られない |
| 表示名・タブ名の入力 | 前後の空白を除き、制御文字・U+2028 / U+2029 を拒み、100 文字まで(`project/store.rs:82-99`、`terminal/state.rs:106-123`)。ターミナルにもログにも書かない |
| ログ・応答への絶対パスの漏れ | 複製の失敗は決まった文言に置き換える(`service.rs:760-768`)。見回り・git・プロセス名の経路に標準エラーへの出力は無い |
| シークレット | 対象のファイルの範囲では見当たらない(gitleaks は未実施) |

## 未確認のこと

- 実機での動作(HEAD の読み取りが遅い共有や File Provider の上で止まるか、貼り付けの挙動)
- xterm.js 6.0.0 が bracketed paste のときに、貼り付けの中の ESC などを取り除くか
- `package.json` の版の上げが M6 のブランチのものか、公開から 2 週間の規則を満たすか
- `npm audit` / `cargo audit` による既知の脆弱性(SCA)、gitleaks によるシークレットの検出
- `src/` の通信の API(`fetch(` など)の grep(境界検査に任せた)

## 推奨アクション

1. **(MEDIUM・難易度 低)** `path_text` / `paths_text` で、制御文字・U+2028 / U+2029 を含むパスのコピーを拒む(挿入と同じ規則)。1 件のコピー(`copy_path`)と複数のコピー(`copy_entry_paths`)の両方に効く。
2. **(LOW・難易度 低)** `sanitize_process_name` に、ブランチ名と同じ書式の文字の除外を足す(共通の関数にする)。
3. **(LOW・難易度 低)** `state.json` の `customName` を、読み込み時に `custom_name_from_input` で検査し直す。
4. **(LOW・難易度 中)** `gitdir:` の先を、指し返しの `gitdir` ファイルで確かめる。HEAD の読み取りが遅いプロジェクトは間引くか、見回りとは別のスレッドで読む。
5. **(INFO)** 複製の衝突による再試行に小さな上限を設ける。`docs/project.md` の依存の版の表を `package.json` に合わせる。

## 次回スキャン推奨事項

- `npm audit --omit=dev` と `cargo audit`(導入は本人の判断)で、上がった版(mermaid・dompurify・CodeMirror 系)の既知の脆弱性を確かめる
- gitleaks で、ブランチの履歴のシークレットを確かめる
- 名前に改行・ESC・U+202E を含むファイルを置いたフォルダで、ツリーの表示・パスのコピー・挿入・複製を E2E か実機で確かめる
- `.git` ファイルの `gitdir:` を FIFO・存在しない共有・深いリンクの連鎖に向けたときの見回りの応答時間を、`npm run perf` などで測る
