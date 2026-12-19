# ADR-025: ターミナルの URL を ⌘クリックで既定のブラウザで開く(ブラウザを開く規則の変更)

- 状態: Accepted(実機の手触りは本人の確認待ち)
- 日付: 2026-12-19
- 関係: FR-047(URL を ⌘クリックで開く)、計画書 `output/tasks/PLAN_m6-polish.md` の T61b と【要確認】8、ADR-018(新しい版の確認。ブラウザを開くのは Releases のページだけ、という規則の出どころ)、ADR-024 §3(T61b を止めて本人の確認に回した)、NFR-008(外へ通信しない)

## 背景(本人の決定。原文、2026-12-19)

「３については規則を変えよう。コマンドFの検索をたそう。」

「３」は司令塔が本人に示した 3 つめの確認(計画書の【要確認】8「URL を開く経路を足してよいか」。推奨 A: `http`・`https` だけ足す)。
本人は A を選び、`docs/development-patterns.md` §1 の「ブラウザで開くのは `DesktopPort::open_release_page` で、Releases のページの下だけ」を変えることを認めた。

## 決定

### 1. 変えた規則

- 前: ブラウザで開くのは `DesktopPort::open_release_page` の 1 つだけで、URL は Rust が版から作る Releases のページの下だけ
- 後: `DesktopPort` の口を 2 つにする。`open_release_page`(前のまま)と `open_web_url`(本人がターミナルの URL を ⌘クリックしたときだけ)
- アプリ自身は通信しない(NFR-008 と ADR-018 の通信の例外は変えない)。開くのは既定のブラウザ

### 2. 安全の条件

1. 開くのは本人が ⌘ を押しながらクリックしたときだけ。ホバー・出力・⌘ の無いクリックでは開かない(⌘ の無いクリックは今までどおり選択など)
2. 画面は URL の文字列を `open_url({url})` に渡すだけ。開いてよいかは `arin-core` の純粋な関数 `web_url::check_web_url` が決める:
   - スキームは `http`・`https` だけ(大文字・小文字は問わない)。`file:`・`javascript:`・`data:`・独自スキームは拒む
   - `//` のあとにホストがある。ポートは数字で 65535 まで
   - ユーザー名・パスワード(`user:pass@`。`@` が authority にあるもの)を拒む
   - 長さは 2048 バイトまで【仮定】
   - 空白・制御文字・書字方向の制御・幅の無い文字(`arin_core::text::is_hidden_or_control`)を含まない
   - 【仮定】ASCII でない文字を含まない(見た目の似た文字のホスト=同形異字を避ける。日本語のパスや IDN は百分率符号化・punycode の形なら通る)
   - URL に使えない記号(`<>"\`{}|^` と `\`)を含まない
3. 拒んだら何も開かず、理由の短い文(URL は載せない)をツリーの知らせ(プロジェクトに結び付けない知らせ)に出す
4. 開くのは `arin-platform` の `MacDesktop::open_web_url`(`NSWorkspace::openURL`。`open_release_page` と同じ作り)。口の側でも `check_web_url` を確かめ直す。
   シェル・`open` コマンド・プロセスの起動は使わない。呼ぶのはコマンドの受け口の外のスレッド(`spawn_blocking`)
5. 新しい依存を足さない(`@xterm/addon-web-links` は入れない)。xterm.js 6 の `registerLinkProvider`(ふつうの文字の URL)と `linkHandler`(OSC 8 のリンク)を
   `src/terminal/xterm/` の中で使う。OSC 8 の xterm.js の既定(`confirm` と `window.open`)は使わない
6. OSC 8 は表示の文字と行き先が違いうるので、リンクの上にいるあいだ、ターミナルの左下に行き先の URL と「⌘クリックで開く」を小さく出す
   (ブラウザの下端の表示にならう。ふつうの文字の URL でも同じ札を出す【仮定】)。色はメニューのトークンでライト・ダークに追従
   札はホスト(スキーム・ホスト・ポート)とパス以降を別の要素にし、ホストは切らずに全部見せる(入りきらなければ折り返す)。「…」で切るのはパス以降だけ(`src/logic/terminal/linkHint.ts`)。
   見せきれるように `check_web_url` はホストを 253 バイトまで、ラベルを 63 バイトまで・空のラベルなしに制限する(長いサブドメインで本当のドメインを隠す偽装への対策。レビューの指摘)
7. 境界検査に `browser-open` を足した: Rust の `openURL` は `crates/arin-platform/src/desktop/` だけ、画面のソースに `window.open`・`location.assign`・`location.replace` を書かない
   (理由: URL の検査を通らない経路を作らないため。ほかの場所から開く経路が足されたら検査で止まる)

### 3. URL の見つけ方(`src/logic/terminal/urlFind.ts`・`urlRanges.ts`。純粋)

- `http://`・`https://` で始まり、前が英数字でないもの。URL の文字は ASCII の表示できる文字だけで、空白・制御文字・全角の文字・引用符・山括弧・バッククォートで切る
- 末尾の句読点(`.,;:!?`)を外し、URL の中で対になっていない閉じ括弧(`)]}`)を外す(`Foo_(bar)` は残す)
- 折り返しでつながった行(上下 64 行まで)をまとめて探し、行をまたぐ URL も 1 つのリンクにする。全角の文字は幅 2 のセルとして桁を数える

## 却下した案

| 案 | 理由 |
| -- | ---- |
| `@xterm/addon-web-links` を使う | 新しい依存になる。xterm.js 本体の `registerLinkProvider` で足り、見つけ方を自前の純粋な関数にすればテストできる |
| 画面で URL を検査して、Rust はそのまま開く | 画面の検査は書き換えうる。開く判断は Rust(`arin-core`)が持つ。画面は文字列を渡すだけ |
| `/usr/bin/open` で開く | プロセスの起動になり、引数の扱いを誤ると別のものを開きうる。既存の `NSWorkspace` の口で足りる |
| ⌘ なしのクリックで開く | 選択や TUI のクリックと取り違えて開いてしまう。macOS の Terminal.app・iTerm2 も ⌘クリック |
| OSC 8 は開くたびに確認のダイアログを出す(xterm.js の既定) | 確認が毎回出ると煩わしく、本人の判断は ⌘クリックで足りる。代わりにホバーで行き先を出す |
| `file:`・独自スキームも開く | 既定のアプリでファイルや別のアプリを起動しうる(ADR-018 の「開いてよいもの」の考えと同じく狭く保つ) |

## 影響

- `docs/development-patterns.md` §1 の「ブラウザで開くのは…」の行、`docs/data-model.md` のコマンドの一覧(`open_url`)を直した
- `DesktopPort` に `open_web_url` が増えた(結合テストの偽物も足した)
- 実機でしか確かめられない点: 本物のブラウザが開くこと、⌘ を押したときのカーソル・下線の見え方、マウスを使うアプリ(vim の mouse=a など)が動いているときの ⌘クリック、
  Claude Code などが出す長い URL の折り返し
