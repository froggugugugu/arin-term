//! カードに出す状態の見回り(計画書 T57b、FR-012)。
//!
//! ルートへの追従の見回り(`patrol.rs`)と同じスレッドで、同じ間隔(1 秒)ごとに [`StatusPatrol::tick`] を呼ぶ
//! (スレッドを増やさない)。1 回の見回りでは、全ターミナルの前面を調べて実行中の印に当てる
//! (`SessionRegistry::refresh_running`。待たない。変わったときだけ写しを送る)。

use crate::sessions::SessionRegistry;

/// カードの状態の見回りの 1 回分。見回りのスレッドが所有する(テストは `tick` を直接呼ぶ)。
#[derive(Debug, Default)]
pub struct StatusPatrol {}

impl StatusPatrol {
    #[must_use]
    pub fn new() -> Self {
        Self {}
    }

    /// 見回りの 1 回分。待たない。
    pub fn tick(&mut self, sessions: &SessionRegistry) {
        sessions.refresh_running();
    }
}
