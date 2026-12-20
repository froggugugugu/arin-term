//! デスクトップとパスのコマンド(設計書 §5.2 の「デスクトップ」、§7.1「パスをターミナルへ」、§12、計画書 T42d)。
//! FR-015(パスのコピー)、FR-016・FR-024(ターミナルへの挿入)、FR-018(Finder で表示・開く)、FR-035。
//!
//! 画面からは「プロジェクト ID + ルート基準の相対パス(`RelPath`)」と、宛先のターミナルの ID と列挙の値だけを受け取る。
//! 絶対パスも、挿入する文字列も受け取らない。**ターミナルへ書く文字列はここで `insertion_text` から作る**(エスケープ済みで、
//! 末尾は空白 1 つ。Enter を含まない)。応答(`FileOpOutcome`)と失敗の文言に絶対パスを載せない
//! (「絶対パスをコピー」はペーストボードに書くだけ。ポートの失敗の文言は絶対パスを含むので使わない)。
//!
//! 対象は `PathScopeGuard` を通す: ルートの外を指すリンクを経由する経路は拒否する。項目そのもののリンクはたどらない
//! (Finder ではリンク自体を選んで表示する。「開く」はリンクを開かない【仮定】)。
//! 「開く」はふつうのファイルだけ(フォルダは画面が開閉する。`.app` もフォルダなので起動しない)。実行できるファイル
//! (実行の権限があるもの)は、既定のアプリ(ターミナル)で実行されうるので開かない【仮定】。実行の権限が無くても
//! 既定のアプリが実行・起動・インストールする種類(`UNOPENABLE_EXTENSIONS` の拡張子)も開かない。
//!
//! Finder・アプリへの受け渡し(`openURL:` は少し待つことがある)とペーストボードと PTY への書き込みは、待ってよいスレッドで行う。

use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use arin_core::fileops::scope::{PathScopeGuard, ScopeError};
use arin_core::fileops::{FileOpOutcome, NotAllowedReason};
use arin_core::open_with::{OpenWithApp, OpenWithEntry, build_choices, is_inside_projects};
use arin_core::paths::format::{
    PathFormatError, insertion_path_kind, insertion_text, path_text, paths_text,
};
use arin_core::paths::shell::has_control_char;
use arin_core::paths::{PathKind, RelPath};
use arin_core::ports::desktop::{AppCandidate, DesktopError, DesktopPort};
use arin_core::ports::fs::{EntryKind, FileSystemPort};
use arin_core::ports::pasteboard::PasteboardPort;
use arin_core::project::{ProjectError, ProjectId};
use arin_core::terminal::{TerminalError, TerminalId};
use arin_core::web_url::check_web_url;
use tauri::{AppHandle, Manager, Runtime};

use crate::sessions::{SessionError, SessionRegistry};

/// デスクトップとパスの操作。Tauri の管理状態に登録する。
pub struct Desktop {
    sessions: SessionRegistry,
    fs: Arc<dyn FileSystemPort>,
    desktop: Arc<dyn DesktopPort>,
    pasteboard: Arc<dyn PasteboardPort>,
    open_with: OpenWithChoices,
    /// ホーム(「このアプリケーションで開く」の同じ名前の候補に添える置き場所を `~` に縮める)。
    home: Option<PathBuf>,
}

impl Desktop {
    #[must_use]
    pub fn new(
        sessions: SessionRegistry,
        fs: Arc<dyn FileSystemPort>,
        desktop: Arc<dyn DesktopPort>,
        pasteboard: Arc<dyn PasteboardPort>,
        home: Option<PathBuf>,
    ) -> Self {
        Self {
            sessions,
            fs,
            desktop,
            pasteboard,
            open_with: OpenWithChoices::default(),
            home,
        }
    }

    /// 項目を Finder で選んだ状態で表示する(FR-018)。ルート(空の相対パス)も表示できる。リンクはリンク自体を選ぶ。
    ///
    /// # Errors
    ///
    /// その ID のプロジェクトが無いとき(文言。絶対パスを載せない)。以下の操作も同じ。
    pub fn reveal(&self, id: &ProjectId, path: &RelPath) -> Result<FileOpOutcome, String> {
        self.with_root(id, |guard, _root| {
            let target = match scoped_any(guard, path) {
                Ok(target) => target,
                Err(e) => return e.into(),
            };
            from_desktop(
                self.desktop.reveal_in_finder(&target),
                "Finder で表示できませんでした",
            )
        })
    }

    /// ターミナルの URL を既定のブラウザで開く(本人の ⌘クリック。T61b。ADR-025)。
    /// 開くのは `check_web_url` を通した `http`・`https` の URL だけ。
    ///
    /// # Errors
    ///
    /// 開かなかった理由(知らせに出す短い文。URL は載せない)。
    pub fn open_url(&self, url: &str) -> Result<(), String> {
        check_web_url(url).map_err(|reason| reason.message().to_owned())?;
        self.desktop
            .open_web_url(url)
            .map_err(|_| "ブラウザで開けませんでした".to_owned())
    }

    /// ファイルを既定のアプリで開く(FR-018)。フォルダ・リンク・実行できるファイル・ルートは開かない。
    ///
    /// # Errors
    ///
    /// その ID のプロジェクトが無いとき。
    pub fn open(&self, id: &ProjectId, path: &RelPath) -> Result<FileOpOutcome, String> {
        self.with_root(id, |guard, _root| match openable_file(guard, path) {
            Ok(file) => from_desktop(
                self.desktop.open_with_default_app(&file),
                "既定のアプリで開けませんでした",
            ),
            Err(outcome) => outcome,
        })
    }

    /// 「このアプリケーションで開く」の候補(T59f。FR-034)。対象は「開く」と同じ規則のファイルだけで、それ以外
    /// (フォルダ・リンク・実行できるもの・無いもの)は空。候補には番号を振り直し(前の問い合わせの番号は使えなくなる)、
    /// 番号とアプリのバンドルのパスを覚える。画面へは表示名と番号だけを返す。
    ///
    /// # Errors
    ///
    /// その ID のプロジェクトが無いとき。
    pub fn list_open_with(
        &self,
        id: &ProjectId,
        path: &RelPath,
    ) -> Result<Vec<OpenWithApp>, String> {
        // 問い合わせの前に世代を取る(OS への問い合わせは待つことがあり、別の問い合わせと終わる順が入れ替わる)。
        let generation = self.open_with.begin();
        let mut file = None;
        self.with_root(id, |guard, _root| {
            if let Ok(found) = openable_file(guard, path) {
                file = Some(found);
            }
            done()
        })?;
        let mut candidates = match file {
            Some(file) => self.desktop.applications_for(&file).unwrap_or_default(),
            None => Vec::new(),
        };
        if !candidates.is_empty() {
            // 登録しているプロジェクトのルートの下にあるアプリは出さない(実パスで比べる)。
            let roots = self.real_project_roots();
            candidates.retain(|candidate| !is_inside_projects(&real_path(&candidate.app), &roots));
        }
        Ok(self
            .open_with
            .replace(generation, id, path, candidates, self.home.as_deref()))
    }

    /// 登録しているプロジェクトのルートの実パス(実パスにできないものは最後に分かっていたパス)。
    fn real_project_roots(&self) -> Vec<PathBuf> {
        self.sessions
            .project_roots()
            .into_iter()
            .map(|project| real_path(project.root.last_known_path()))
            .collect()
    }

    /// ファイルを、候補の番号 `app_id` のアプリで開く(T59f)。番号は直前の `list_open_with` で同じプロジェクト・
    /// 同じファイルに振ったものだけ受け付ける。開く直前に OS へ問い合わせ直し、そのアプリがいまの一覧にあることを確かめる
    /// (画面が任意のアプリを指定できない。そのあいだに消えたアプリでは開かない)。
    ///
    /// # Errors
    ///
    /// その ID のプロジェクトが無いとき。
    pub fn open_with(
        &self,
        id: &ProjectId,
        path: &RelPath,
        app_id: u32,
    ) -> Result<FileOpOutcome, String> {
        let Some(app) = self.open_with.app_for(id, path, app_id) else {
            return Ok(failed(
                "このアプリでは開けません。もう一度メニューを開いてください",
            ));
        };
        self.with_root(id, |guard, _root| {
            let file = match openable_file(guard, path) {
                Ok(file) => file,
                Err(outcome) => return outcome,
            };
            let listed = match self.desktop.applications_for(&file) {
                Ok(apps) => apps.into_iter().any(|candidate| candidate.app == app),
                Err(DesktopError::NotFound(_)) => return FileOpOutcome::NotFound,
                Err(DesktopError::Failed(_)) => false,
            };
            if !listed {
                return failed("このアプリでは開けません。もう一度メニューを開いてください");
            }
            from_desktop(
                self.desktop.open_with_application(&file, &app),
                "このアプリで開けませんでした",
            )
        })
    }

    /// 項目のパス(相対か絶対か)をペーストボードに文字列で書く(FR-015)。エスケープせず、末尾に空白を付けない。
    /// ルートの絶対パスは相対パスを空にして呼ぶ。ルートの相対パス(空の文字列)は書かずに `NotAllowed(RootItself)`。
    ///
    /// # Errors
    ///
    /// その ID のプロジェクトが無いとき。
    pub fn copy_path(
        &self,
        id: &ProjectId,
        path: &RelPath,
        kind: PathKind,
    ) -> Result<FileOpOutcome, String> {
        if path.is_root() && kind == PathKind::Relative {
            // 範囲の検査の前に決める(空の文字列でペーストボードを消さない)。プロジェクトの有無は確かめる。
            return self.with_root(id, |_, _| FileOpOutcome::NotAllowed {
                reason: NotAllowedReason::RootItself,
            });
        }
        self.with_root(id, |guard, root| {
            if let Err(e) = scoped_any(guard, path) {
                return e.into();
            }
            let text = match path_text(root, path, kind) {
                Ok(text) => text,
                Err(e) => return copy_format_failed(&e),
            };
            match self.pasteboard.write_text(&text) {
                Ok(()) => done(),
                Err(_) => failed("クリップボードに書けませんでした"),
            }
        })
    }

    /// 複数の項目のパス(相対か絶対か)を、渡した順に改行(`\n`)でつないでペーストボードに書く(T59d。FR-033)。
    /// 末尾に改行を付けない。どれか 1 つでもルートの外・見つからないなら何も書かない(途中まで書かない)。
    /// ルートの相対パス(空の文字列)を含むなら書かずに `NotAllowed(RootItself)`、空の並びは書かずに `Failed`。
    ///
    /// # Errors
    ///
    /// その ID のプロジェクトが無いとき。
    pub fn copy_paths(
        &self,
        id: &ProjectId,
        paths: &[RelPath],
        kind: PathKind,
    ) -> Result<FileOpOutcome, String> {
        if kind == PathKind::Relative && paths.iter().any(RelPath::is_root) {
            return self.with_root(id, |_, _| FileOpOutcome::NotAllowed {
                reason: NotAllowedReason::RootItself,
            });
        }
        self.with_root(id, |guard, root| {
            for path in paths {
                if let Err(e) = scoped_any(guard, path) {
                    return e.into();
                }
            }
            if paths.is_empty() {
                return failed("コピーするパスがありません");
            }
            let text = match paths_text(root, paths, kind) {
                Ok(text) => text,
                Err(e) => return copy_format_failed(&e),
            };
            match self.pasteboard.write_text(&text) {
                Ok(()) => done(),
                Err(_) => failed("クリップボードに書けませんでした"),
            }
        })
    }

    /// 項目のパスを、エスケープして末尾に空白を 1 つ付けてターミナル `terminal` に書く(FR-016・FR-024)。Enter は送らない。
    /// 宛先が同じプロジェクトのターミナルなら相対パス、違えば絶対パス(§15.2 #6 の A)。
    /// パスが 1 つも無ければ何もしない。宛先が無い・動いていないときは何も書かずに `Failed`。
    ///
    /// # Errors
    ///
    /// その ID のプロジェクトが無いとき。
    pub fn insert_path(
        &self,
        id: &ProjectId,
        paths: &[RelPath],
        terminal: &TerminalId,
    ) -> Result<FileOpOutcome, String> {
        self.with_root(id, |guard, root| {
            for path in paths {
                if let Err(e) = scoped_any(guard, path) {
                    return e.into();
                }
            }
            if paths.is_empty() {
                return done();
            }
            let snapshot = self.sessions.snapshot();
            let Some(destination) = snapshot.terminals.iter().find(|t| &t.id == terminal) else {
                return failed(TERMINAL_NOT_FOUND);
            };
            let kind = destination
                .project_id
                .as_ref()
                .map_or(PathKind::Absolute, |dest| insertion_path_kind(id, dest));
            self.write_insertion(root, paths, kind, terminal)
        })
    }

    /// プロジェクトのルートの絶対パスを、エスケープして末尾に空白を 1 つ付けてターミナル `terminal` に書く
    /// (カードをターミナルへドラッグ。ADR-023)。Enter は送らない。宛先が同じプロジェクトのターミナルでも絶対パス
    /// (項目の挿入と違い、`.` にしない)。見つからないプロジェクトは何も書かずに `NotFound`。
    ///
    /// # Errors
    ///
    /// その ID のプロジェクトが無いとき。
    pub fn insert_root_path(
        &self,
        id: &ProjectId,
        terminal: &TerminalId,
    ) -> Result<FileOpOutcome, String> {
        self.with_root(id, |_, root| {
            self.write_insertion(root, &[RelPath::root()], PathKind::Absolute, terminal)
        })
    }

    /// 挿入の文字列を作ってターミナルに書く。宛先が無い・動いていないときは何も書かずに `Failed`。
    fn write_insertion(
        &self,
        root: &Path,
        paths: &[RelPath],
        kind: PathKind,
        terminal: &TerminalId,
    ) -> FileOpOutcome {
        let Ok(text) = insertion_text(root, paths, kind) else {
            return failed("パスを文字列にできませんでした");
        };
        // `insertion_text` は制御文字を含まない形にする。念のため、改行などが混じっていたら書かない。
        if has_control_char(&text) {
            return failed("パスを文字列にできませんでした");
        }
        match self.sessions.write(terminal, text.as_bytes()) {
            Ok(()) => done(),
            Err(SessionError::Terminal(TerminalError::NotFound(_))) => failed(TERMINAL_NOT_FOUND),
            Err(SessionError::Terminal(
                TerminalError::NotStarted(_) | TerminalError::Exited(_),
            )) => failed("挿入先のターミナルが動いていません"),
            Err(_) => failed("ターミナルに書き込めませんでした"),
        }
    }

    /// ルートを引いて範囲の検査を作り、`op` を呼ぶ。ルートが見つからないプロジェクトは何もせずに `NotFound`。
    fn with_root(
        &self,
        id: &ProjectId,
        op: impl FnOnce(&PathScopeGuard<'_>, &Path) -> FileOpOutcome,
    ) -> Result<FileOpOutcome, String> {
        let Some(root) = self.root(id)? else {
            return Ok(FileOpOutcome::NotFound);
        };
        Ok(op(&PathScopeGuard::new(self.fs.as_ref(), &root), &root))
    }

    /// プロジェクト `id` のルートの絶対パス(登録したパス)。見つからない(ゴミ箱の中を含む)プロジェクトは `None`
    /// (`FileOps::root` と同じ)。
    fn root(&self, id: &ProjectId) -> Result<Option<PathBuf>, String> {
        let card = self
            .sessions
            .snapshot()
            .projects
            .into_iter()
            .find(|p| &p.id == id)
            .ok_or_else(|| ProjectError::NotFound(id.clone()).to_string())?;
        if card.missing {
            return Ok(None);
        }
        self.sessions
            .project_root_path(id)
            .map(Some)
            .map_err(|e| e.to_string())
    }
}

const TERMINAL_NOT_FOUND: &str = "挿入先のターミナルが見つかりません";

/// パスのコピーの文字列を作れなかったときの応答。制御文字を含む名前は、貼り付けた先のシェルでコマンドとして
/// 走りうるので書かず、理由を知らせに出す(ペーストボードには何も書かない)。文言に絶対パスを載せない。
fn copy_format_failed(error: &PathFormatError) -> FileOpOutcome {
    match error {
        PathFormatError::ControlCharacter => {
            failed("改行などの制御文字を含む名前のパスはコピーできません")
        }
        _ => failed("パスを文字列にできませんでした"),
    }
}

/// 実行の権限が無くても、既定のアプリが実行・起動・インストールする種類の拡張子(小文字。比べるときは大文字・小文字を
/// 区別しない)。ターミナルのスクリプト・Java・アプリと配布物・AppleScript・Automator・URL を開く書類。
pub const UNOPENABLE_EXTENSIONS: &[&str] = &[
    "terminal",
    "command",
    "tool",
    "jar",
    "app",
    "pkg",
    "mpkg",
    "dmg",
    "scpt",
    "scptd",
    "applescript",
    "workflow",
    "action",
    "webloc",
    "inetloc",
    "fileloc",
    "url",
];

/// 名前の拡張子が `UNOPENABLE_EXTENSIONS` のどれかか。`.command` のように名前全体が `.` + 拡張子のものも含める。
fn has_unopenable_extension(path: &Path) -> bool {
    let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
        return false;
    };
    let extension = match name.rsplit_once('.') {
        Some((_, extension)) => extension,
        None => return false,
    };
    UNOPENABLE_EXTENSIONS
        .iter()
        .any(|unopenable| extension.eq_ignore_ascii_case(unopenable))
}

/// 「開く」「このアプリケーションで開く」の対象を検査し、操作に使う絶対パスを返す。ふつうのファイルだけ
/// (フォルダ・リンク・その他の種類・実行につながる拡張子・実行の権限があるものは開かない)。
fn openable_file(guard: &PathScopeGuard<'_>, path: &RelPath) -> Result<PathBuf, FileOpOutcome> {
    let entry = guard.entry(path).map_err(FileOpOutcome::from)?;
    match entry.kind {
        EntryKind::File => {}
        EntryKind::Directory => return Err(failed("フォルダは開けません")),
        EntryKind::DirectoryLink | EntryKind::FileLink => return Err(failed("リンクは開けません")),
        EntryKind::Other => return Err(failed("この種類の項目は開けません")),
    }
    if has_unopenable_extension(&entry.path) {
        return Err(failed(
            "この種類のファイルは開けません。Finder で表示から開いてください",
        ));
    }
    match is_executable(&entry.path) {
        Ok(false) => Ok(entry.path),
        Ok(true) => Err(failed("実行できるファイルは開けません")),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Err(FileOpOutcome::NotFound),
        Err(_) => Err(failed("ファイルを扱えませんでした")),
    }
}

/// 「このアプリケーションで開く」の候補の覚え(T59f)。最後に始めた問い合わせの 1 回分だけ持つ(プロジェクト・ファイル・
/// 番号 → アプリのバンドルのパス)。番号は問い合わせのたびに続きから振る(前のメニューの番号は当たらない)。
/// 古い問い合わせがあとに終わっても覚えを替えない(世代番号)。
#[derive(Debug, Default)]
struct OpenWithChoices {
    inner: Mutex<OpenWithInner>,
}

#[derive(Debug, Default)]
struct OpenWithInner {
    next_id: u32,
    /// 最後に始めた問い合わせの世代番号。
    generation: u64,
    listed: Option<(ProjectId, RelPath, Vec<OpenWithEntry>)>,
}

impl OpenWithChoices {
    fn lock(&self) -> std::sync::MutexGuard<'_, OpenWithInner> {
        self.inner
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
    }

    /// 問い合わせを始める。返した世代番号を `replace` に渡す(問い合わせは別々のスレッドで並んで走るので、
    /// あとに始めた問い合わせが先に終わりうる)。
    fn begin(&self) -> u64 {
        let mut inner = self.lock();
        inner.generation = inner.generation.wrapping_add(1);
        inner.generation
    }

    /// 候補を作って覚え直し、画面へ返す形にする。`generation` が最後に始めた問い合わせのものでなければ
    /// (より新しい問い合わせがある)、覚えを替えずに空を返す(古い答えで新しいメニューの番号を消さない)。
    fn replace(
        &self,
        generation: u64,
        id: &ProjectId,
        path: &RelPath,
        candidates: Vec<AppCandidate>,
        home: Option<&Path>,
    ) -> Vec<OpenWithApp> {
        let mut inner = self.lock();
        if inner.generation != generation {
            return Vec::new();
        }
        let first = inner.next_id.wrapping_add(1);
        let entries = build_choices(candidates, first, home);
        let count = u32::try_from(entries.len()).unwrap_or(u32::MAX);
        inner.next_id = first.wrapping_add(count);
        let choices = entries.iter().map(|e| e.choice.clone()).collect();
        inner.listed = Some((id.clone(), path.clone(), entries));
        choices
    }

    /// 番号 `app_id` のアプリ(同じプロジェクト・同じファイルに振ったものだけ)。
    fn app_for(&self, id: &ProjectId, path: &RelPath, app_id: u32) -> Option<PathBuf> {
        let inner = self.lock();
        let (listed_id, listed_path, entries) = inner.listed.as_ref()?;
        if listed_id != id || listed_path != path {
            return None;
        }
        entries
            .iter()
            .find(|e| e.choice.id == app_id)
            .map(|e| e.app.clone())
    }
}

/// ルート(フォルダとして)か既存の項目かを検査し、操作に使う絶対パス(ルートは実パス、項目は親の実パス + 名前)を返す。
fn scoped_any(guard: &PathScopeGuard<'_>, path: &RelPath) -> Result<PathBuf, ScopeError> {
    if path.is_root() {
        guard.folder(path).map(|folder| folder.real)
    } else {
        guard.entry(path).map(|entry| entry.path)
    }
}

/// 実パス(リンクをたどったもの)。たどれなければそのまま(無いアプリは開く直前の確かめで開かない)。
fn real_path(path: &Path) -> PathBuf {
    std::fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf())
}

/// 実行の権限(所有者・グループ・その他のどれか)があるか。リンクはたどらない(呼ぶ側がふつうのファイルと確かめてある)。
fn is_executable(path: &Path) -> std::io::Result<bool> {
    let meta = std::fs::symlink_metadata(path)?;
    Ok(meta.permissions().mode() & 0o111 != 0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn 実行につながる拡張子は大文字小文字を区別せずに見分ける() {
        for name in [
            "a.command",
            "B.COMMAND",
            "c.WebLoc",
            ".command",
            "x.tar.dmg",
            "s.applescript",
        ] {
            assert!(
                has_unopenable_extension(Path::new("/x").join(name).as_path()),
                "{name}"
            );
        }
        for name in ["a.md", "command", "a.command.md", "a.commands", "a.", "url"] {
            assert!(
                !has_unopenable_extension(Path::new("/x").join(name).as_path()),
                "{name}"
            );
        }
    }

    fn candidate(path: &str, name: &str) -> AppCandidate {
        AppCandidate {
            app: PathBuf::from(path),
            name: name.to_owned(),
            is_default: false,
        }
    }

    #[test]
    fn 古い問い合わせがあとに終わっても新しい覚えを上書きしない() {
        let choices = OpenWithChoices::default();
        let project = ProjectId::parse("00000000-0000-4000-8000-000000000001").unwrap();
        let a = RelPath::parse("a.md").unwrap();
        let b = RelPath::parse("b.md").unwrap();
        // A を問い合わせ、応答の前に B を問い合わせる。B が先に終わり、A があとに終わる。
        let generation_a = choices.begin();
        let generation_b = choices.begin();
        let listed_b = choices.replace(
            generation_b,
            &project,
            &b,
            vec![candidate("/A/B.app", "B")],
            None,
        );
        let listed_a = choices.replace(
            generation_a,
            &project,
            &a,
            vec![candidate("/A/A.app", "A")],
            None,
        );
        assert!(listed_a.is_empty(), "古い問い合わせは候補を返さない");
        assert_eq!(
            choices.app_for(&project, &b, listed_b[0].id),
            Some(PathBuf::from("/A/B.app")),
            "B の候補は選べる"
        );
        assert_eq!(choices.app_for(&project, &a, listed_b[0].id), None);
    }

    #[test]
    fn 一覧は小文字で重なりが無い() {
        for (i, extension) in UNOPENABLE_EXTENSIONS.iter().enumerate() {
            assert_eq!(*extension, extension.to_ascii_lowercase());
            assert!(!extension.contains('.'));
            assert!(
                !UNOPENABLE_EXTENSIONS[..i].contains(extension),
                "{extension}"
            );
        }
    }
}

/// デスクトップのポートの結果を応答にする。失敗の文言(絶対パスを含む)は使わず、決まった文言にする。
fn from_desktop(result: Result<(), DesktopError>, message: &str) -> FileOpOutcome {
    match result {
        Ok(()) => done(),
        Err(DesktopError::NotFound(_)) => FileOpOutcome::NotFound,
        Err(DesktopError::Failed(_)) => failed(message),
    }
}

fn done() -> FileOpOutcome {
    FileOpOutcome::Done { select: None }
}

fn failed(message: &str) -> FileOpOutcome {
    FileOpOutcome::Failed {
        message: message.to_owned(),
    }
}

/// `op` を待ってよいスレッドで `Desktop` に対して行う。
async fn on_blocking_thread<R: Runtime>(
    app: AppHandle<R>,
    op: impl FnOnce(&Desktop) -> Result<FileOpOutcome, String> + Send + 'static,
) -> Result<FileOpOutcome, String> {
    tauri::async_runtime::spawn_blocking(move || op(&app.state::<Desktop>()))
        .await
        .map_err(|e| format!("操作を完了できなかった: {e}"))?
}

/// 項目 `path` を Finder で表示する(ルートは空の文字列。FR-018)。
#[tauri::command]
pub async fn reveal_entry<R: Runtime>(
    app: AppHandle<R>,
    project_id: ProjectId,
    path: RelPath,
) -> Result<FileOpOutcome, String> {
    on_blocking_thread(app, move |d| d.reveal(&project_id, &path)).await
}

/// ファイル `path` を開けるアプリの候補(T59f。表示名と番号だけ。アプリのパスは画面へ返さない)。
#[tauri::command]
pub async fn list_open_with_apps<R: Runtime>(
    app: AppHandle<R>,
    project_id: ProjectId,
    path: RelPath,
) -> Result<Vec<OpenWithApp>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        app.state::<Desktop>().list_open_with(&project_id, &path)
    })
    .await
    .map_err(|e| format!("操作を完了できなかった: {e}"))?
}

/// ファイル `path` を候補の番号 `app_id` のアプリで開く(T59f。FR-034)。
#[tauri::command]
pub async fn open_entry_with<R: Runtime>(
    app: AppHandle<R>,
    project_id: ProjectId,
    path: RelPath,
    app_id: u32,
) -> Result<FileOpOutcome, String> {
    on_blocking_thread(app, move |d| d.open_with(&project_id, &path, app_id)).await
}

/// ファイル `path` を既定のアプリで開く(FR-018。フォルダは画面が開閉する)。
#[tauri::command]
pub async fn open_entry<R: Runtime>(
    app: AppHandle<R>,
    project_id: ProjectId,
    path: RelPath,
) -> Result<FileOpOutcome, String> {
    on_blocking_thread(app, move |d| d.open(&project_id, &path)).await
}

/// 項目 `path` のパス(`kind` が相対か絶対か)をクリップボードに書く(FR-015)。パスは画面に返さない。
#[tauri::command]
pub async fn copy_entry_path<R: Runtime>(
    app: AppHandle<R>,
    project_id: ProjectId,
    path: RelPath,
    kind: PathKind,
) -> Result<FileOpOutcome, String> {
    on_blocking_thread(app, move |d| d.copy_path(&project_id, &path, kind)).await
}

/// 項目 `paths` のパス(`kind` が相対か絶対か)を、渡した順に改行区切りでクリップボードに書く(T59d。FR-033)。
/// パスは画面に返さない。
#[tauri::command]
pub async fn copy_entry_paths<R: Runtime>(
    app: AppHandle<R>,
    project_id: ProjectId,
    paths: Vec<RelPath>,
    kind: PathKind,
) -> Result<FileOpOutcome, String> {
    on_blocking_thread(app, move |d| d.copy_paths(&project_id, &paths, kind)).await
}

/// 項目 `paths` のパスを、Rust がエスケープしてターミナル `terminal_id` の入力行に書く(FR-016・FR-024)。Enter は送らない。
#[tauri::command]
pub async fn insert_entry_path<R: Runtime>(
    app: AppHandle<R>,
    project_id: ProjectId,
    paths: Vec<RelPath>,
    terminal_id: TerminalId,
) -> Result<FileOpOutcome, String> {
    on_blocking_thread(app, move |d| {
        d.insert_path(&project_id, &paths, &terminal_id)
    })
    .await
}

/// プロジェクト `project_id` のルートの絶対パスを、Rust がエスケープしてターミナル `terminal_id` の入力行に書く
/// (カードをターミナルへドラッグ。ADR-023)。Enter は送らない。
#[tauri::command]
pub async fn insert_project_path<R: Runtime>(
    app: AppHandle<R>,
    project_id: ProjectId,
    terminal_id: TerminalId,
) -> Result<FileOpOutcome, String> {
    on_blocking_thread(app, move |d| d.insert_root_path(&project_id, &terminal_id)).await
}

/// 本人が ⌘クリックしたターミナルの URL を既定のブラウザで開く(T61b。ADR-025)。画面は URL の文字列を渡すだけで、
/// 開いてよいかは Rust が決める。拒んだら何も開かず、理由の短い文を返す。
///
/// # Errors
///
/// 開かなかった理由(短い文)。
#[tauri::command]
pub async fn open_url<R: Runtime>(app: AppHandle<R>, url: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || app.state::<Desktop>().open_url(&url))
        .await
        .map_err(|_| "ブラウザで開けませんでした".to_owned())?
}
