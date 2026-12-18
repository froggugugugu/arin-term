//! カードに出す状態の見回り(計画書 T57b・T57e、FR-011・FR-012)。
//!
//! ルートへの追従の見回り(`patrol.rs`)と同じスレッドで、同じ間隔(1 秒)ごとに [`StatusPatrol::tick`] を呼ぶ
//! (スレッドを増やさない)。1 回の見回りでは:
//!
//! 1. 全ターミナルの前面を調べて実行中の印と前面のプロセス名(T57c)に当てる(`SessionRegistry::refresh_running`。待たない)
//! 2. 見つかっているプロジェクトのルートの `.git` から HEAD を読み(`GitInfoPort`。git は実行しない)、ブランチ名に当てる
//!    (`SessionRegistry::apply_branches`)。見つからないプロジェクトは読まずに「無し」にする
//!
//! どちらも値が変わったときだけ写しを送る(`notify` を通す)。読むのは Workspace のロックの外。

use std::sync::Arc;

use arin_core::git::branch_from_head;
use arin_core::ports::git::GitInfoPort;
use arin_core::project::ProjectId;

use crate::sessions::SessionRegistry;

/// カードの状態の見回りの 1 回分。見回りのスレッドが所有する(テストは `tick` を直接呼ぶ)。
pub struct StatusPatrol {
    git: Arc<dyn GitInfoPort>,
}

impl StatusPatrol {
    #[must_use]
    pub fn new(git: Arc<dyn GitInfoPort>) -> Self {
        Self { git }
    }

    /// 見回りの 1 回分。待たない(小さなファイルを読むだけ)。
    pub fn tick(&mut self, sessions: &SessionRegistry) {
        sessions.refresh_running();
        let branches: Vec<(ProjectId, Option<String>)> = sessions
            .project_roots()
            .into_iter()
            .map(|target| {
                let branch = if target.missing {
                    None
                } else {
                    self.git
                        .read_head(target.root.last_known_path())
                        .and_then(|head| branch_from_head(&head))
                };
                (target.id, branch)
            })
            .collect();
        sessions.apply_branches(&branches);
    }
}
