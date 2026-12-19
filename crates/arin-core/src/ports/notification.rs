//! macOS 通知のポート(FR-045 の 3 項目め。計画書 T57f、ADR-026)。実装は `arin-platform/src/notification/`
//! (`UNUserNotificationCenter`)。
//!
//! 許可を求めるのは、本人が設定「通知」を ON にしたときだけ(起動時に求めない)。出す中身は
//! `crate::notification::NotificationContent`(プロジェクトの表示名とタブ名だけ。ターミナルの出力は載せない)。

use thiserror::Error;

use crate::notification::NotificationContent;

/// 通知を使えない・出せなかった理由。文は設定画面にそのまま出す。
#[derive(Debug, Clone, PartialEq, Eq, Error)]
pub enum NotificationError {
    /// この起動のしかたでは通知を使えない(アプリのバンドルの外から動かしている。開発起動・テストなど)。
    #[error("この起動のしかたでは通知を使えません(配布用の Arin.app で起動したときだけ使えます)")]
    Unavailable,
    /// 許可されていない(本人が拒んだ、または署名の無い .app などで OS が許さない)。
    #[error(
        "通知が許可されていません。システム設定の「通知」で Arin を許可してください(署名の無い .app では使えないことがあります)"
    )]
    Denied,
    /// 許可の確かめや通知の受け渡しに失敗した。
    #[error("通知の許可を確かめられませんでした")]
    Failed,
}

/// 出したあとで、OS が通知を受け付けなかったと分かったときに呼ぶ関数(`NotificationPort::post` に渡す)。
/// OS の答えは別のスレッドで届くので、呼ぶのもそのスレッドからになりうる。受け付けられたときは呼ばない。
pub type RejectionReport = Box<dyn FnOnce(NotificationError) + Send>;

/// 通知を出す口。
pub trait NotificationPort: Send + Sync {
    /// 通知の許可を求める(初めてなら OS が本人に尋ねる)。答えが出るまで待つ(上限あり)。
    ///
    /// # Errors
    ///
    /// 使えない起動のしかた(`Unavailable`)、許可されない(`Denied`)、確かめられない(`Failed`)。
    fn request_authorization(&self) -> Result<(), NotificationError>;

    /// 通知を 1 つ出す。待たない(OS への受け渡しだけ)。OS が受け付けなかったと後から分かったら `rejected` を呼ぶ
    /// (許可が無い=OS の設定で取り消されたなら `Denied`。ADR-026)。許可の状態を前もって問い合わせはしない。
    ///
    /// # Errors
    ///
    /// 使えない起動のしかた(`Unavailable`)。このときは `rejected` を呼ばない。
    fn post(
        &self,
        content: &NotificationContent,
        rejected: RejectionReport,
    ) -> Result<(), NotificationError>;
}
