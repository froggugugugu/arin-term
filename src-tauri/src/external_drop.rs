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
//! 衝突のあとの呼び直しは、最初の呼び出しと同じプロジェクト・同じ置く先(実パス。`ExternalDrop::skip_for`)だけ受ける。
//! 写しているあいだは同じ番号の次の呼び出しを受けない。衝突の確認で中止したら、画面が `discard_external_drop` で捨てる。

use std::path::PathBuf;
use std::sync::{Mutex, MutexGuard, PoisonError};

use arin_core::fileops::FileOpOutcome;
use arin_core::fileops::clipboard::PasteReport;
use arin_core::fileops::external_drop::{ExternalDragEvent, ExternalDrop};
use arin_core::project::ProjectId;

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
    /// 預かっているドロップ。
    pending: Option<Pending>,
}

#[derive(Debug)]
struct Pending {
    token: u32,
    drop: ExternalDrop,
    /// 衝突を返したコピーのプロジェクト(以後の呼び直しはこのプロジェクトだけ)。
    project: Option<ProjectId>,
    /// 写している最中か(そのあいだは同じ番号を受けない)。
    busy: bool,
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
        inner.pending = Some(Pending {
            token,
            drop: ExternalDrop::new(paths),
            project: None,
            busy: false,
        });
        Some(ExternalDragEvent::Drop { token, count, x, y })
    }

    /// 番号 `token` のドロップを登録のために取り出す(取り出したら捨てる)。違う番号・写している最中なら `None`。
    pub fn take(&self, token: u32) -> Option<Vec<PathBuf>> {
        let mut inner = self.lock();
        match &inner.pending {
            Some(pending) if pending.token == token && !pending.busy => inner
                .pending
                .take()
                .map(|pending| pending.drop.paths().to_vec()),
            _ => None,
        }
    }

    /// 番号 `token` のドロップをプロジェクト `project` へ写し始める。写しの中身を返し(コピーのあいだロックを
    /// 持たないため)、`settle` まで同じ番号を受けない。違う番号・写している最中・衝突のあとに別のプロジェクトなら `None`。
    #[must_use]
    pub fn begin_copy(&self, token: u32, project: &ProjectId) -> Option<ExternalDrop> {
        let mut inner = self.lock();
        let pending = inner.pending.as_mut()?;
        if pending.token != token
            || pending.busy
            || pending
                .project
                .as_ref()
                .is_some_and(|bound| bound != project)
        {
            return None;
        }
        pending.busy = true;
        Some(pending.drop.clone())
    }

    /// `begin_copy` で始めたコピーの結果を映す。衝突なら置く先・置き終えた数・プロジェクトを覚えて残し(対処を付けた
    /// 呼び直しのため)、ほかは捨てる。そのあいだに新しいドロップがあれば・捨てられていれば何もしない。
    pub fn settle(&self, token: u32, project: &ProjectId, report: &PasteReport) {
        let mut inner = self.lock();
        let Some(pending) = inner.pending.as_mut() else {
            return;
        };
        if pending.token != token {
            return;
        }
        if matches!(report.outcome, FileOpOutcome::Conflict { .. }) {
            pending.drop.settle(report);
            pending.project = Some(project.clone());
            pending.busy = false;
        } else {
            inner.pending = None;
        }
    }

    /// 番号 `token` のドロップを捨てる(衝突の確認で中止した・画面が使わないと決めた)。違う番号なら何もしない。
    pub fn discard(&self, token: u32) {
        let mut inner = self.lock();
        if inner.pending.as_ref().is_some_and(|p| p.token == token) {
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

    fn project(n: u8) -> ProjectId {
        ProjectId::from_random_bytes([n; 16])
    }

    fn conflict() -> PasteReport {
        PasteReport {
            outcome: FileOpOutcome::Conflict {
                name: "a".into(),
                total: 1,
            },
            done: 0,
            dest: Some(PathBuf::from("/root")),
            source_gone: false,
        }
    }

    #[test]
    fn コピーは衝突のあいだだけ残し済んだら捨てる() {
        let drops = ExternalDrops::new();
        drops.on_drop(paths(&["/a"]), 0.0, 0.0);
        assert!(drops.begin_copy(1, &project(1)).is_some());
        drops.settle(1, &project(1), &conflict());
        assert!(drops.begin_copy(1, &project(1)).is_some());
        drops.settle(
            1,
            &project(1),
            &PasteReport::nothing(FileOpOutcome::Done { select: None }),
        );
        assert!(
            drops.begin_copy(1, &project(1)).is_none(),
            "済んだ番号は使えない"
        );
    }

    #[test]
    fn 衝突のあとの呼び直しは同じプロジェクトだけ受ける() {
        let drops = ExternalDrops::new();
        drops.on_drop(paths(&["/a"]), 0.0, 0.0);
        assert!(drops.begin_copy(1, &project(1)).is_some());
        drops.settle(1, &project(1), &conflict());
        assert!(
            drops.begin_copy(1, &project(2)).is_none(),
            "別のプロジェクト"
        );
        assert!(drops.begin_copy(1, &project(1)).is_some());
    }

    #[test]
    fn 写しているあいだは同じ番号でもう一度写せない() {
        let drops = ExternalDrops::new();
        drops.on_drop(paths(&["/a"]), 0.0, 0.0);
        assert!(drops.begin_copy(1, &project(1)).is_some());
        assert!(drops.begin_copy(1, &project(1)).is_none());
        assert_eq!(drops.take(1), None, "写しているあいだは登録にも使えない");
    }

    #[test]
    fn 捨てる口は同じ番号の預かりだけを捨てる() {
        let drops = ExternalDrops::new();
        drops.on_drop(paths(&["/a"]), 0.0, 0.0);
        assert!(drops.begin_copy(1, &project(1)).is_some());
        drops.settle(1, &project(1), &conflict());
        drops.discard(2);
        assert!(
            drops.begin_copy(1, &project(1)).is_some(),
            "違う番号では捨てない"
        );
        drops.settle(1, &project(1), &conflict());
        drops.discard(1);
        assert!(drops.begin_copy(1, &project(1)).is_none());
        assert_eq!(drops.take(1), None);
    }
}
