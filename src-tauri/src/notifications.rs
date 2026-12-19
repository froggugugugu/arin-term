//! アテンションの macOS 通知(FR-045 の 3 項目め。計画書 T57f、ADR-026)。
//!
//! - 出すかの判断と中身は `arin-core`(`Workspace::note_attention_event`)。ここは口(`NotificationPort`)を持ち、
//!   セッション管理の出し口(`SessionRegistry::set_notification_sink`)から呼ばれて渡すだけ
//! - 許可を求めるのは、本人が設定画面で ON にしたときだけ([`enable`])。起動時には求めない。
//!   許可が取れたときだけ設定を ON にし、取れなければ OFF のまま理由の文を返す(設定画面に出す)
//! - 出せなかったとき(バンドルの外など)は標準エラーに `[arin:notify]` で理由の種類だけを出す(中身は出さない)
//! - 出したあとで許可が無いと分かったら(OS の設定で取り消された)、ON にして拒まれたときと同じく設定を OFF に戻して保存し、
//!   理由の文を写しの `notificationsNotice` で設定画面に出す([`turn_off`]。許可の状態を前もって問い合わせはしない)

use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use arin_core::notification::NotificationContent;
use arin_core::ports::notification::{NotificationError, NotificationPort, RejectionReport};
use tauri::{AppHandle, Manager, Runtime};

use crate::sessions::SessionRegistry;

/// 標準エラーの頭。
pub const DIAGNOSTIC_PREFIX: &str = "[arin:notify]";

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(PoisonError::into_inner)
}

/// 通知の口(Tauri の管理する状態)。
pub struct Notifier {
    port: Mutex<Arc<dyn NotificationPort>>,
}

impl Notifier {
    #[must_use]
    pub fn new(port: Arc<dyn NotificationPort>) -> Self {
        Self {
            port: Mutex::new(port),
        }
    }

    /// 口を差し替える(結合テストが偽物に替える。本物は `MacNotifications`)。
    pub fn use_port(&self, port: Arc<dyn NotificationPort>) {
        *lock(&self.port) = port;
    }

    fn port(&self) -> Arc<dyn NotificationPort> {
        Arc::clone(&lock(&self.port))
    }

    /// 通知を 1 つ出す。出せなくてもアプリは続ける(標準エラーに理由の種類だけ)。OS が受け付けなかったと後から
    /// 分かったら `rejected` が呼ばれる。
    pub fn post(&self, content: &NotificationContent, rejected: RejectionReport) {
        if let Err(e) = self.port().post(content, rejected) {
            eprintln!("{DIAGNOSTIC_PREFIX} 通知を出せなかった({e:?})");
        }
    }

    /// 通知の許可を求める(答えが出るまで待つ。メインスレッドから呼ばない)。
    ///
    /// # Errors
    ///
    /// 使えない・許可されない・確かめられないとき。
    pub fn request_authorization(&self) -> Result<(), NotificationError> {
        self.port().request_authorization()
    }
}

/// アテンションの通知を出す(セッション管理の出し口から呼ぶ)。出したあとで許可が無いと分かったら、設定を OFF に戻して
/// 理由を写しに載せる([`turn_off`]。ON にして拒まれたときと同じ扱い。ADR-026)。
pub fn post<R: Runtime>(app: &AppHandle<R>, content: &NotificationContent) {
    let handle = app.clone();
    let rejected: RejectionReport = Box::new(move |e| match e {
        NotificationError::Denied => {
            turn_off(&handle, &e);
        }
        other => eprintln!("{DIAGNOSTIC_PREFIX} 通知が受け付けられなかった({other:?})"),
    });
    app.state::<Notifier>().post(content, rejected);
}

/// 設定「通知」を OFF に戻して保存し、理由の文を写しの `notificationsNotice` に載せる。返すのは同じ文
/// (ON にして許可が取れなかったときは、設定画面へコマンドの失敗としても返す)。
fn turn_off<R: Runtime>(app: &AppHandle<R>, e: &NotificationError) -> String {
    let reason = e.to_string();
    app.state::<SessionRegistry>()
        .turn_off_notifications(reason.clone());
    reason
}

/// 設定「通知」を ON にする: 許可を求め、取れたら ON にして写しを送る。取れなければ OFF のままにして理由の文を返す。
/// 答えを待つので、メインスレッドから呼ばない(コマンドは別のスレッドで呼ぶ)。
///
/// # Errors
///
/// 許可が取れなかったとき(設定画面に出す短い文)。
pub fn enable<R: Runtime>(app: &AppHandle<R>) -> Result<(), String> {
    match app.state::<Notifier>().request_authorization() {
        Ok(()) => {
            app.state::<SessionRegistry>().set_notifications(true);
            Ok(())
        }
        Err(e) => Err(turn_off(app, &e)),
    }
}

/// 設定「通知」を切り替える(`set_notifications` のコマンドの中身)。OFF は許可に触れずにすぐ切り替える。
///
/// # Errors
///
/// ON にしようとして許可が取れなかったとき。
pub fn set_enabled<R: Runtime>(app: &AppHandle<R>, enabled: bool) -> Result<(), String> {
    if enabled {
        enable(app)
    } else {
        app.state::<SessionRegistry>().set_notifications(false);
        Ok(())
    }
}
