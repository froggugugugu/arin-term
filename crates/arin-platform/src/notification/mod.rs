//! アテンションの macOS 通知(`arin_core::ports::notification::NotificationPort` の実装。FR-045、T57f、ADR-026)。
//!
//! `UNUserNotificationCenter` を直接呼ぶ(objc2-user-notifications。プロセスを起動しない・外へ通信しない)。
//!
//! - アプリのバンドル(`.app`)の外から動いているとき(`cargo test`・開発起動)は、通知の中心を取らずに
//!   `Unavailable` を返す。バンドルの外で `currentNotificationCenter` を呼ぶと例外で落ちることがあるため([`bundle_ready`])
//! - 許可を求めるのは `request_authorization` だけ(呼ぶのは本人が設定を ON にしたとき)。答えは別のスレッドで届くので、
//!   チャネルで上限 [`AUTHORIZATION_TIMEOUT`] まで待つ
//! - 出すのは題と本文だけ(音・バッジ・添付は付けない)。識別子が同じなら通知センターで新しいものに置き換わる
//! - どのスレッドからでも呼べる(`UNUserNotificationCenter` はスレッドを選ばない)。中で autoreleasepool を張る

use std::sync::mpsc;
use std::time::Duration;

use arin_core::notification::NotificationContent;
use arin_core::ports::notification::{NotificationError, NotificationPort};
use block2::RcBlock;
use objc2::rc::autoreleasepool;
use objc2::runtime::Bool;
use objc2_foundation::{NSBundle, NSError, NSString};
use objc2_user_notifications::{
    UNAuthorizationOptions, UNMutableNotificationContent, UNNotificationRequest,
    UNUserNotificationCenter,
};

/// 許可の答えを待つ上限(本人が OS の確認に答えるまで待つので長め)。超えたら `Failed`。
pub const AUTHORIZATION_TIMEOUT: Duration = Duration::from_secs(120);

/// `UNUserNotificationCenter` による [`NotificationPort`] の実装。状態を持たない。
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct MacNotifications;

impl MacNotifications {
    /// 作る。
    #[must_use]
    pub fn new() -> Self {
        Self
    }
}

impl NotificationPort for MacNotifications {
    fn request_authorization(&self) -> Result<(), NotificationError> {
        if !bundle_ready() {
            return Err(NotificationError::Unavailable);
        }
        let (tx, rx) = mpsc::channel::<Result<(), NotificationError>>();
        autoreleasepool(|_| {
            let center = UNUserNotificationCenter::currentNotificationCenter();
            let handler = RcBlock::new(move |granted: Bool, _error: *mut NSError| {
                // 拒まれたときも、署名の無い .app などで OS が許さないとき(エラーが付く)も、同じ案内にする
                let answer = if granted.as_bool() {
                    Ok(())
                } else {
                    Err(NotificationError::Denied)
                };
                // 上限を過ぎて受け手がいなくても構わない
                let _ = tx.send(answer);
            });
            center.requestAuthorizationWithOptions_completionHandler(
                UNAuthorizationOptions::Alert,
                &handler,
            );
        });
        rx.recv_timeout(AUTHORIZATION_TIMEOUT)
            .unwrap_or(Err(NotificationError::Failed))
    }

    fn post(&self, content: &NotificationContent) -> Result<(), NotificationError> {
        if !bundle_ready() {
            return Err(NotificationError::Unavailable);
        }
        autoreleasepool(|_| {
            let body = UNMutableNotificationContent::new();
            body.setTitle(&NSString::from_str(&content.title));
            body.setBody(&NSString::from_str(&content.body));
            let request = UNNotificationRequest::requestWithIdentifier_content_trigger(
                &NSString::from_str(&content.key),
                &body,
                None,
            );
            // 受け渡しの結果は待たない(許可が無ければ OS が黙って捨てる)
            UNUserNotificationCenter::currentNotificationCenter()
                .addNotificationRequest_withCompletionHandler(&request, None);
        });
        Ok(())
    }
}

/// アプリのバンドル(拡張子 `.app` のフォルダで、バンドル ID を持つ)から動いているか。
/// 開発起動の実行ファイルは Info.plist を埋め込んでいてバンドル ID を持つことがあるので、場所も確かめる。
#[must_use]
pub fn bundle_ready() -> bool {
    autoreleasepool(|_| {
        let bundle = NSBundle::mainBundle();
        let has_id = bundle
            .bundleIdentifier()
            .is_some_and(|id| !id.to_string().is_empty());
        has_id && is_app_bundle_path(&bundle.bundlePath().to_string())
    })
}

/// バンドルの場所が `.app` のフォルダか(末尾の `/` は無視する)。
#[must_use]
pub fn is_app_bundle_path(path: &str) -> bool {
    path.trim_end_matches('/')
        .rsplit('/')
        .next()
        .is_some_and(|name| name.len() > ".app".len() && name.ends_with(".app"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn app_のフォルダだけをバンドルとみなす() {
        assert!(is_app_bundle_path("/Applications/Arin.app"));
        assert!(is_app_bundle_path("/Applications/Arin.app/"));
        assert!(!is_app_bundle_path("/Users/me/arin-term/target/debug"));
        assert!(!is_app_bundle_path("/tmp/.app"));
        assert!(!is_app_bundle_path(""));
    }

    #[test]
    fn テストの実行ファイルはバンドルの外なので使えないを返す() {
        // cargo test はバンドルの外なので、通知の中心に触れずに Unavailable を返す(落ちない)
        assert!(!bundle_ready());
        let port = MacNotifications::new();
        assert_eq!(
            port.request_authorization(),
            Err(NotificationError::Unavailable)
        );
        let content = NotificationContent::compose(
            &arin_core::terminal::TerminalId::new("terminal-1"),
            "p",
            "t",
        );
        assert_eq!(port.post(&content), Err(NotificationError::Unavailable));
    }

    /// 本物の通知を出す(署名済みの .app の中からだけ意味がある。手で `--ignored` を付けて回す)。
    #[test]
    #[ignore = "本物の通知センターに出す。バンドルの中からだけ動く"]
    fn 本物の通知を出す() {
        let port = MacNotifications::new();
        port.request_authorization().expect("許可");
        let content = NotificationContent::compose(
            &arin_core::terminal::TerminalId::new("terminal-test"),
            "Arin のテスト",
            "ターミナル 1",
        );
        port.post(&content).expect("出せる");
    }
}
