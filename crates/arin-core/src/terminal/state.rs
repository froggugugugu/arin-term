//! ターミナルの ID・状態・失敗と、寸法の検証(設計書 §5.1、§6.1 の `TerminalStore`)。
//!
//! タブの並びと表示中のタブは `store.rs`(`TerminalStore`)。アテンションなどは M6 で足す。

use std::fmt;

use serde::{Deserialize, Serialize};
use thiserror::Error;
use ts_rs::TS;

use super::ShellLaunchError;
use crate::ports::PtySize;

/// ターミナルの識別子。画面とのやり取りでは文字列。
#[derive(Debug, Clone, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize, TS)]
pub struct TerminalId(String);

impl TerminalId {
    /// 文字列から作る。中身の検査はしない(存在しない ID は操作のときに `NotFound` になる)。
    #[must_use]
    pub fn new(id: impl Into<String>) -> Self {
        Self(id.into())
    }

    /// 文字列としての中身。
    #[must_use]
    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl fmt::Display for TerminalId {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

/// ターミナルの状態。
///
/// `NotStarted` → (最初の接続で起動)→ `Running` → (シェルが終わる)→ `Exited`。
/// 起動に失敗したら `Failed` になり、次の接続でもう一度起動を試す。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum TerminalStatus {
    /// まだ起動していない(画面が接続すると起動する)。
    NotStarted,
    /// シェルが動いている。
    Running,
    /// シェルが終わった。
    Exited {
        /// 終了コード。分からないときは `null`。
        code: Option<u32>,
        /// シグナルで終わったときのシグナルの名前。
        signal: Option<String>,
    },
    /// 起動に失敗した。
    Failed {
        /// 理由(画面に出す)。
        message: String,
    },
}

/// ターミナルの操作を受け付けられない理由。
#[derive(Debug, Clone, PartialEq, Eq, Error)]
pub enum TerminalError {
    /// その ID のターミナルが無い。
    #[error("ターミナル {0} が見つからない")]
    NotFound(TerminalId),
    /// 寸法が 0 を含む、または上限(`MAX_ROWS`・`MAX_COLS`)を超える。
    #[error("ターミナルの寸法 {rows} 行 × {cols} 桁は使えない(行は 1〜1000、桁は 1〜2000 にする)")]
    InvalidSize {
        /// 受け取った行数。
        rows: u16,
        /// 受け取った桁数。
        cols: u16,
    },
    /// まだシェルが起動していない(接続の前、または起動に失敗した)。
    #[error("ターミナル {0} はまだ起動していない")]
    NotStarted(TerminalId),
    /// シェルが終わっている。
    #[error("ターミナル {0} のシェルは終了している")]
    Exited(TerminalId),
    /// 起動の仕様を組み立てられなかった。
    #[error(transparent)]
    Launch(#[from] ShellLaunchError),
    /// タブ名が長すぎる(前後の空白を除いた文字数。T57d)。
    #[error("名前は {max} 文字までです")]
    NameTooLong {
        /// 上限の文字数。
        max: usize,
    },
    /// タブ名に改行などの制御文字がある(T57d)。
    #[error("名前に改行やタブなどの制御文字は使えません")]
    NameHasControl,
}

/// 手で付けるタブ名の上限の文字数(前後の空白を除いた Unicode のスカラー値の数。T57d。【仮定】プロジェクトの表示名と同じ)。
pub const MAX_TERMINAL_NAME_CHARS: usize = 100;

/// 入力されたタブ名を保存値にする(T57d、FR-046)。前後の空白(全角の空白を含む)を除き、空なら自動の名前に戻す `None`。
/// 制御文字(C0・DEL・C1)と行・段落の区切り(U+2028・U+2029)は拒む(プロジェクトの表示名と同じ規則)。
///
/// # Errors
///
/// 制御文字があるとき(`NameHasControl`)、長すぎるとき(`NameTooLong`)。
pub fn custom_label_from_input(input: &str) -> Result<Option<String>, TerminalError> {
    let name = input.trim();
    if name
        .chars()
        .any(|c| c.is_control() || matches!(c, '\u{2028}' | '\u{2029}'))
    {
        return Err(TerminalError::NameHasControl);
    }
    if name.is_empty() {
        return Ok(None);
    }
    if name.chars().count() > MAX_TERMINAL_NAME_CHARS {
        return Err(TerminalError::NameTooLong {
            max: MAX_TERMINAL_NAME_CHARS,
        });
    }
    Ok(Some(name.to_owned()))
}

/// 行数の上限(計画書 M2 の【仮定】11)。
pub const MAX_ROWS: u16 = 1_000;
/// 桁数の上限(計画書 M2 の【仮定】11)。
pub const MAX_COLS: u16 = 2_000;

/// 画面から受け取った寸法を検証し、PTY の寸法にする。行は 1〜`MAX_ROWS`、桁は 1〜`MAX_COLS`。
///
/// # Errors
///
/// 行か桁が 0 のとき、上限を超えるとき(`TerminalError::InvalidSize`)。
pub fn validate_size(rows: u16, cols: u16) -> Result<PtySize, TerminalError> {
    if !(1..=MAX_ROWS).contains(&rows) || !(1..=MAX_COLS).contains(&cols) {
        return Err(TerminalError::InvalidSize { rows, cols });
    }
    Ok(PtySize { rows, cols })
}
