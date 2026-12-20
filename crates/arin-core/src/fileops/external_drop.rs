//! Finder などアプリの外からツリーへ落とされた項目のコピー(FR-031 の前半、計画書 T60a、ADR-028)。
//!
//! 落とされた絶対パスは画面へ渡さず、アプリ(`src-tauri`)がここで預かる。画面からは「どのドロップか(番号)」と
//! 置く先(プロジェクトの ID・相対パス)だけを受け取る。
//!
//! 写し方はペーストボードのファイルのペースト(`FileOperationService::run_paste` のコピー)と同じ手順を使う:
//! 置く先は範囲の検査(`PathScopeGuard`)を通し、元は親の実パス + 名前にして種類を調べる(リンクはたどらない。
//! リンクはリンク自体を写す)。衝突は件数を付けて 1 回だけ確かめ、対処は全部の衝突に当てる。途中で衝突したら、
//! 置き終えた数を覚えておき、呼び直しで飛ばす。**必ずコピーで、元には触れない**(移動・削除の経路は無い)。
//!
//! ペーストより足した検査: 名前に表示できない文字(改行などの制御文字・書字方向の制御・幅の無い文字。
//! `crate::text`)を含む項目があれば、何も写さずに失敗する。

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::clipboard::PasteReport;

/// 外からのドラッグの様子を画面へ送るイベント(`external-drag`)の中身。**絶対パスも件数以外の中身も載せない**。
///
/// 位置はウィンドウの中身の左上からの CSS ピクセル。画面は位置の下の要素から落とし先を決め、`drop` のときは
/// 番号(`token`)を付けて `copy_external_drop`(ツリーの中)か `register_external_drop`(ほかの場所)を呼ぶ。
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, TS)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum ExternalDragEvent {
    /// ファイルを持ったドラッグがウィンドウの上にある(入った・動いた)。
    Over {
        /// 横の位置。
        x: f64,
        /// 縦の位置。
        y: f64,
    },
    /// ドラッグがウィンドウの外へ出た・取り消された。
    Leave,
    /// 落とされた。項目はアプリが `token` の番号で預かっている。
    Drop {
        /// 預かったドロップの番号(新しいドロップで前のものは捨てる)。
        token: u32,
        /// 落とされた項目の数。
        count: u32,
        /// 横の位置。
        x: f64,
        /// 縦の位置。
        y: f64,
    },
}

/// 1 回のドロップで受け取る項目の数の上限(これを超えるドロップは何も写さない)。
pub const MAX_EXTERNAL_DROP_ITEMS: usize = 1000;

/// 預かっている外からのドロップ 1 回分(落とされた順の絶対パスと、途中で衝突したときの進み)。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ExternalDrop {
    paths: Vec<PathBuf>,
    /// 途中で衝突したときの置く先(実パス)と、先頭から数えて置き終えた数。
    progress: Option<(PathBuf, usize)>,
}

impl ExternalDrop {
    /// 落とされた絶対パス(落とされた順)で作る。
    #[must_use]
    pub fn new(paths: Vec<PathBuf>) -> Self {
        Self {
            paths,
            progress: None,
        }
    }

    /// 落とされた絶対パス。
    #[must_use]
    pub fn paths(&self) -> &[PathBuf] {
        &self.paths
    }

    /// 置く先 `dest`(実パス)で写すときに飛ばす先頭の数。衝突のあとの呼び直しは、最初の呼び出しの置く先と同じときだけ
    /// 受け(置き終えた数を飛ばす)、違う置く先なら `None`(同じ預かりを別の場所へ写させない)。まだ衝突していなければ 0。
    #[must_use]
    pub fn skip_for(&self, dest: &Path) -> Option<usize> {
        match &self.progress {
            None => Some(0),
            Some((done_dest, done)) if done_dest == dest => Some((*done).min(self.paths.len())),
            Some(_) => None,
        }
    }

    /// 衝突の結果を映す。置く先と置き終えた数を覚える(以後の呼び直しはこの置く先だけ。置く先が分からなければ忘れる)。
    pub fn settle(&mut self, report: &PasteReport) {
        self.progress = report.dest.clone().map(|dest| (dest, report.done));
    }

    /// 名前に表示できない文字を含む項目があるか(あれば何も写さない)。
    #[must_use]
    pub fn has_hidden_or_control_name(&self) -> bool {
        self.paths.iter().any(|path| {
            path.file_name()
                .is_some_and(|name| !crate::text::is_displayable(&name.to_string_lossy()))
        })
    }
}
