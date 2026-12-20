//! Finder などアプリの外から落とされた項目の預かり(FR-031 の前半、計画書 T60a、ADR-028)。
//!
//! 落とされた絶対パスは画面へ渡さない。Tauri のウィンドウのドラッグ&ドロップのイベント(`WindowEvent::DragDrop`)で
//! ここが受け取り、画面へは位置と件数と番号(`token`)だけを `external-drag` で送る(`ExternalDragEvent`)。
//! 画面は位置の下の要素から落とし先を決め、番号を付けて次のどちらかを呼ぶ:
//!
//! - ツリーのフォルダの行・ファイルの行(その親)・ヘッダ・余白: `copy_external_drop`(プロジェクトの ID と相対パス)。
//!   **必ずコピー**で、元には触れない(`FileOps::copy_external_drop`)
//! - それ以外(カード・ターミナル・タブなど): `register_external_drop`。これまでどおりフォルダだけを登録する
//!   (FR-001、M2 の【仮定】7。ターミナルへ落としたときの挙動も変えない)
//!
//! 預かるのは最後のドロップ 1 回分だけ(新しいドロップで前のものは捨てる)。登録は 1 回で捨て、コピーは衝突の
//! 確認のあいだだけ残し、済んだ・失敗したら捨てる(同じ番号で 2 回写さない)。中身はメモリだけで保存しない。

use std::path::PathBuf;
use std::sync::{Mutex, MutexGuard, PoisonError};

use arin_core::fileops::FileOpOutcome;
use arin_core::fileops::clipboard::PasteReport;
use arin_core::fileops::external_drop::{ExternalDragEvent, ExternalDrop};

/// 外からのドロップの預かり。Tauri の管理状態に登録する。
#[derive(Debug, Default)]
pub struct ExternalDrops {
    inner: Mutex<Inner>,
}

#[derive(Debug, Default)]
struct Inner {
    /// ファイルを持ったドラッグがウィンドウの上にあるか(入ったときに決める。動いたことを送るかに使う)。
    dragging: bool,
    /// 最後に渡した番号。
    last_token: u32,
    /// 預かっているドロップ(番号と中身)。
    pending: Option<(u32, ExternalDrop)>,
}

impl ExternalDrops {
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    fn lock(&self) -> MutexGuard<'_, Inner> {
        self.inner.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// ドラッグがウィンドウに入った。ファイルを持っていれば(`has_paths`)、画面へ送る中身を返す。
    pub fn on_enter(&self, has_paths: bool, x: f64, y: f64) -> Option<ExternalDragEvent> {
        self.lock().dragging = has_paths;
        has_paths.then_some(ExternalDragEvent::Over { x, y })
    }

    /// ドラッグが動いた。ファイルを持ったドラッグのときだけ、画面へ送る中身を返す。
    pub fn on_over(&self, x: f64, y: f64) -> Option<ExternalDragEvent> {
        self.lock()
            .dragging
            .then_some(ExternalDragEvent::Over { x, y })
    }

    /// ドラッグが外へ出た・取り消された。
    pub fn on_leave(&self) -> Option<ExternalDragEvent> {
        std::mem::take(&mut self.lock().dragging).then_some(ExternalDragEvent::Leave)
    }

    /// 落とされた。項目があれば預かり(前のものは捨てる)、画面へ送る中身(番号・件数・位置)を返す。
    pub fn on_drop(&self, paths: Vec<PathBuf>, x: f64, y: f64) -> Option<ExternalDragEvent> {
        let mut inner = self.lock();
        inner.dragging = false;
        if paths.is_empty() {
            return Some(ExternalDragEvent::Leave);
        }
        inner.last_token = inner.last_token.wrapping_add(1);
        let token = inner.last_token;
        let count = u32::try_from(paths.len()).unwrap_or(u32::MAX);
        inner.pending = Some((token, ExternalDrop::new(paths)));
        Some(ExternalDragEvent::Drop { token, count, x, y })
    }

    /// 番号 `token` のドロップを登録のために取り出す(取り出したら捨てる)。違う番号なら `None`。
    pub fn take(&self, token: u32) -> Option<Vec<PathBuf>> {
        let mut inner = self.lock();
        match &inner.pending {
            Some((pending, _)) if *pending == token => {
                inner.pending.take().map(|(_, drop)| drop.paths().to_vec())
            }
            _ => None,
        }
    }

    /// 番号 `token` のドロップの写し(コピーのあいだロックを持たないため)。違う番号なら `None`。
    #[must_use]
    pub fn get(&self, token: u32) -> Option<ExternalDrop> {
        match &self.lock().pending {
            Some((pending, drop)) if *pending == token => Some(drop.clone()),
            _ => None,
        }
    }

    /// コピーの結果を映す。衝突なら置き終えた数を覚えて残し(対処を付けた呼び直しのため)、ほかは捨てる。
    /// そのあいだに新しいドロップがあれば(番号が違えば)何もしない。
    pub fn settle(&self, token: u32, report: &PasteReport) {
        let mut inner = self.lock();
        let Some((pending, drop)) = inner.pending.as_mut() else {
            return;
        };
        if *pending != token {
            return;
        }
        if matches!(report.outcome, FileOpOutcome::Conflict { .. }) {
            drop.settle(report);
        } else {
            inner.pending = None;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn paths(list: &[&str]) -> Vec<PathBuf> {
        list.iter().map(PathBuf::from).collect()
    }

    #[test]
    fn ファイルを持たないドラッグは画面へ送らない() {
        let drops = ExternalDrops::new();
        assert_eq!(drops.on_enter(false, 1.0, 2.0), None);
        assert_eq!(drops.on_over(1.0, 2.0), None);
        assert_eq!(drops.on_leave(), None);
        assert_eq!(
            drops.on_enter(true, 1.0, 2.0),
            Some(ExternalDragEvent::Over { x: 1.0, y: 2.0 })
        );
        assert_eq!(
            drops.on_over(3.0, 4.0),
            Some(ExternalDragEvent::Over { x: 3.0, y: 4.0 })
        );
        assert_eq!(drops.on_leave(), Some(ExternalDragEvent::Leave));
    }

    #[test]
    fn 落とすと番号と件数だけを返し新しいドロップで前のものを捨てる() {
        let drops = ExternalDrops::new();
        let first = drops.on_drop(paths(&["/a", "/b"]), 5.0, 6.0);
        assert_eq!(
            first,
            Some(ExternalDragEvent::Drop {
                token: 1,
                count: 2,
                x: 5.0,
                y: 6.0
            })
        );
        drops.on_drop(paths(&["/c"]), 0.0, 0.0);
        assert_eq!(drops.take(1), None, "前の番号は使えない");
        assert_eq!(drops.take(2), Some(paths(&["/c"])));
        assert_eq!(drops.take(2), None, "取り出したら捨てる");
        assert_eq!(
            drops.on_drop(Vec::new(), 0.0, 0.0),
            Some(ExternalDragEvent::Leave)
        );
    }

    #[test]
    fn コピーは衝突のあいだだけ残し済んだら捨てる() {
        let drops = ExternalDrops::new();
        drops.on_drop(paths(&["/a"]), 0.0, 0.0);
        let conflict = PasteReport {
            outcome: FileOpOutcome::Conflict {
                name: "a".into(),
                total: 1,
            },
            done: 0,
            dest: Some(PathBuf::from("/root")),
            source_gone: false,
        };
        drops.settle(1, &conflict);
        assert!(drops.get(1).is_some());
        drops.settle(
            1,
            &PasteReport::nothing(FileOpOutcome::Done { select: None }),
        );
        assert!(drops.get(1).is_none());
    }
}
