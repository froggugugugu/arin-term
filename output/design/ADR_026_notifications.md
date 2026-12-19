# ADR-026: アテンションで macOS 通知を出す(設定で ON にしたときだけ)

- 状態: Accepted(本人が 2026-12-19 に「通知を入れよう」と決めた。許可の出方と通知の見た目は、署名済みの `.app` での本人の確認待ち)
- 日付: 2026-12-19
- 関係: FR-045(3 項目め「macOS 通知を有効にしているとき、同じ契機で macOS 通知が出ること」)、計画書 `PLAN_m6-polish.md` の T57f と §3 の 9、ADR-024 の §1 #9 と【要確認】9、ADR-009(objc2 系の版)、ADR-018(設定画面の切替の作法)、T57a(アテンションの印)

## 背景

ADR-024 で macOS 通知(T57f)は「新しい依存。【要確認】9(要るか)」として止めていた。

- 本人の決定(2026-12-19): 「通知を入れよう」。【要確認】9 は「作る(既定 OFF)」に決まった
- 方式は ADR-024 §1 #9 の【仮定】B(`UNUserNotificationCenter` を直接呼ぶ)のまま進めると司令塔が決めた

## 決定

### 1. 方式: `UNUserNotificationCenter` を直接呼ぶ(B)

- `crates/arin-platform/src/notification/` だけが `objc2-user-notifications` 0.3.2 を使う(2025-10-04 公開、Zlib OR Apache-2.0 OR MIT)。許可の答えを受けるブロックに `block2` 0.6.2 を使う
- どちらも `objc2-app-kit`・wry がすでに同じ版で `Cargo.lock` に載せていた。足したのは依存の辺だけで、新しいクレートは 0、objc2 系の版の重複も無い(ADR-009 の規則のとおり)。feature は `std`・`block2`・`UNUserNotificationCenter`・`UNNotificationContent`・`UNNotificationRequest`・`UNNotificationTrigger`(依頼を作る関数が求める)だけ。`objc2-foundation` に `NSBundle` を足した
- プロセスを起動しない(`osascript` などを使わない)。外へ通信しない

### 2. 出す時機と連打の抑え(`arin_core::notification`、`Workspace::note_attention_event`)

- 設定「通知」が ON で、T57a の印と同じ契機(BEL・OSC 9・OSC 777)があり、**アプリ(ウィンドウ)が前面でない、またはそのターミナルを見ていない**(`attended_terminals` に無い)ときに 1 つ出す
- 前面かは、ウィンドウのフォーカスの変化(`WindowEvent::Focused`)で `SessionRegistry::set_app_active` に当てる(起動時は前面とみなす)
- 契機の前から印が立っていれば出さない(印が消えるまで 1 回)。加えて同じターミナルは 10 秒(`MIN_INTERVAL_MS`)のあいだ 2 回目を出さない(前面でなく見ているターミナルでは印が立たないので、こちらで抑える)
- 通知の識別子はターミナルごと(`arin-attention-<ID>`)。通知センターでは同じターミナルの古い通知が新しいものに置き換わる
- 読み取りスレッドは Workspace のロックを手放してから出し口に渡す(写しの送りと同じ。T48c)

### 3. 通知に載せるもの・載せないもの

- 題はプロジェクトの表示名、本文はタブ名(画面の `tabTitle.ts` と同じ順: 手で付けた名前 → 前面のプロセス名 →「ターミナル N」)だけ
- **載せない**: ターミナルの出力、OSC 9・777 の本文(秘密が通知センターやロック画面に出るのを避ける)、パス、音・バッジ・添付
- 題と本文は `arin_core::text` の表示できない文字(制御文字・書字方向の制御・幅の無い文字)を空白に替え、続く空白を 1 つにまとめ、64 文字で切って末尾を「…」にする。空になったら「Arin」「ターミナル」

### 4. 設定と許可

- `state.json` の `ui.notifications`(既定は偽。真のときだけ書く。真偽値でなければ退避せずに偽)。写しの `notifications`。設定画面の「ターミナル」の組に「macOS の通知を出す」の 1 行
- 許可を求めるのは、本人が設定画面で ON にしたときだけ(`set_notifications`。起動時には求めない)。答えはメインスレッドの外で待つ(上限 120 秒)
- 許可が取れたときだけ ON にする。拒まれた・確かめられない・使えない起動のしかたのときは OFF のまま、理由の文を設定画面の行の説明の場所に出す(アプリは落ちない)
- アプリのバンドル(`.app`)の外から動いているとき(`cargo test`・`npm run dev`)は、通知の中心に触れずに「使えない」を返す(`bundle_ready`: バンドル ID があり、バンドルの場所が `.app` のフォルダであること。開発起動の実行ファイルは Info.plist を埋め込んでいてバンドル ID を持つことがあるので、場所も見る)。バンドルの外で `currentNotificationCenter` を呼ぶと例外で落ちることがあるため
- あとから OS の設定で許可を取り消された場合は、通知を出そうとした答え(`addNotificationRequest` の完了で `UNErrorCodeNotificationsNotAllowed`)で知り、ON にして拒まれたときと同じ経路(`notifications::turn_off`)で設定を OFF に戻して保存し、理由の文を写しの `notificationsNotice` で設定画面に出す(許可の状態を毎回問い合わせはしない。本人が切り替えると消える。レビューの指摘で直した)

### 5. クリックしたとき

計画書に決めが無いので作らない【仮定】。通知をクリックすると OS の既定でアプリが前面に来るだけで、該当のターミナルには移らない(通知の委譲先を足す必要があり、署名済みの `.app` でしか確かめられない)。

## 却下した案

| 案 | 理由 |
| -- | ---- |
| A: `tauri-plugin-notification` | プラグインの依存と、画面(JS)側の権限を引き込む。B は既存の objc2 系(ADR-009)と同じ作りで、新しいクレートが増えない |
| `osascript -e 'display notification …'` | プロセスを起動する。本文を引数に渡すので、文字の扱いの誤りが命令の差し込みになりうる。通知の持ち主がスクリプトエディタになる |
| OSC 9・777 の本文を通知に出す | ターミナルの出力が通知センター・ロック画面に出る(秘密が漏れうる) |
| 起動時に許可を求める | 本人が使うと決める前に OS の確認が出る。設定を ON にしたときだけにする |
| 前面かを通知のたびにウィンドウに問い合わせる | 読み取りスレッドからメインスレッドを待つことになる。フォーカスの変化を覚えておく |

## 影響

- テスト: `crates/arin-core/tests/notification.rs`・`workspace_notifications.rs`・`persistence_codec.rs`、`src-tauri/tests/session_attention.rs`(偽の出し口)・`desktop_commands.rs`(偽の口で許可と切替)、`crates/arin-platform/src/notification/`(バンドルの外の守り。本物の通知は `#[ignore]`)、`src/state/actions.test.ts`、`e2e/notifications.spec.ts`(画像は `testreport/e2e/m6/notifications-*.png`)
- 実機(署名済みの `.app`)でしか確かめられないこと: 許可の確認の出方(未署名・ad-hoc では出ない・拒まれる見込み。推測)、通知の見た目、前面でないときに出ること、クリックでアプリが前面に来ること
- 標準エラーの頭 `[arin:notify]`(出せなかったときの理由の種類だけ)
