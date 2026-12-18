//! git のリポジトリの HEAD を読む口(FR-011、計画書 T57e、設計書 §5.3)。実装は `arin-platform/src/git/`。
//!
//! git のコマンドは実行しない。読むのはルートの `.git`(フォルダならその `HEAD`、worktree のファイルなら `gitdir:` の先の
//! `HEAD`)だけで、リポジトリの状態を変えない。中身の解釈は [`crate::git`]。

use std::path::Path;

/// HEAD を読む口。
pub trait GitInfoPort: Send + Sync {
    /// `root` の `.git` を辿って HEAD の中身を返す。git のリポジトリでない・読めない・ふつうのファイルでない・
    /// 大きすぎる([`crate::git::MAX_HEAD_BYTES`] を超える)ときは `None`。待たない(FIFO などで止まらない)。
    fn read_head(&self, root: &Path) -> Option<Vec<u8>>;
}
