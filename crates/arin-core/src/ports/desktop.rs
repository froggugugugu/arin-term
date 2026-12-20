//! デスクトップのポート(FR-018。設計書 §5.4「Finder で表示、開く」、計画書 T38a)。
//!
//! 実装は `arin-platform/src/desktop/`(T40d。`NSWorkspace`)。パスは絶対パス。

use std::path::{Path, PathBuf};

use thiserror::Error;

/// Finder で表示・開くの失敗。原因は実装側の文言をそのまま持つ。
#[derive(Debug, Clone, PartialEq, Eq, Error)]
pub enum DesktopError {
    /// 対象が無い。
    #[error("見つからない: {0}")]
    NotFound(String),
    /// OS が受け付けなかった。
    #[error("Finder やアプリに渡せなかった: {0}")]
    Failed(String),
}

/// ファイルを開けるアプリ 1 つ(「このアプリケーションで開く」。T59f)。`app` はアプリのバンドルの絶対パスで、画面へは渡さない。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AppCandidate {
    /// アプリのバンドルの絶対パス(`/Applications/TextEdit.app` など)。
    pub app: PathBuf,
    /// 表示名(OS が返したもの。表示できる文字かは `crate::open_with` が確かめる)。
    pub name: String,
    /// そのファイルの既定のアプリか。
    pub is_default: bool,
}

/// Finder とアプリに項目を渡す口。
pub trait DesktopPort: Send + Sync {
    /// Finder で項目を選んだ状態で表示する。
    ///
    /// # Errors
    ///
    /// 無いとき(`DesktopError::NotFound`)、OS が受け付けなかったとき(`DesktopError::Failed`)。
    fn reveal_in_finder(&self, path: &Path) -> Result<(), DesktopError>;

    /// 既定のアプリで開く。
    ///
    /// # Errors
    ///
    /// 無いとき(`DesktopError::NotFound`)、OS が受け付けなかったとき(`DesktopError::Failed`)。
    fn open_with_default_app(&self, path: &Path) -> Result<(), DesktopError>;

    /// 既定のブラウザで Releases のページを開く(ADR-018)。開いてよいのは
    /// `crate::update::is_release_page` が通す URL だけ(実装が確かめる)。
    ///
    /// # Errors
    ///
    /// 許していない URL のとき・OS が受け付けなかったとき(`DesktopError::Failed`)。
    fn open_release_page(&self, url: &str) -> Result<(), DesktopError>;

    /// 既定のブラウザで URL を開く(ターミナルの URL の ⌘クリック。ADR-025)。開いてよいのは
    /// `crate::web_url::check_web_url` が通す URL だけ(実装も確かめる)。
    ///
    /// # Errors
    ///
    /// 許していない URL のとき・OS が受け付けなかったとき(`DesktopError::Failed`)。
    fn open_web_url(&self, url: &str) -> Result<(), DesktopError>;

    /// ファイル `path` を開けるアプリの一覧を OS に問い合わせる(T59f。並びは決めない)。シェルもプロセスも使わない。
    ///
    /// # Errors
    ///
    /// 無いとき(`DesktopError::NotFound`)、OS に問い合わせられなかったとき(`DesktopError::Failed`)。
    fn applications_for(&self, path: &Path) -> Result<Vec<AppCandidate>, DesktopError>;

    /// ファイル `path` をアプリ `app`(バンドルの絶対パス)で開く(T59f)。`app` が `applications_for` の一覧にあることは
    /// 呼び出し側が開く直前に確かめる。シェルもプロセスも使わない。
    ///
    /// # Errors
    ///
    /// 無いとき(`DesktopError::NotFound`)、OS が受け付けなかったとき(`DesktopError::Failed`)。
    fn open_with_application(&self, path: &Path, app: &Path) -> Result<(), DesktopError>;
}
