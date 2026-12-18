//! HEAD を読む口(`arin_core::ports::git::GitInfoPort` の実装。FR-011、計画書 T57e)。
//!
//! git のコマンドは実行しない(プロセスを起動しない)。読むのは次だけで、書き込みはしない:
//!
//! - ルートの `.git` がフォルダなら、その中の `HEAD`
//! - ルートの `.git` がふつうのファイル(worktree)なら、その中身(`gitdir: <パス>`。上限
//!   [`MAX_DOTGIT_FILE_BYTES`])と、`gitdir:` の先の `HEAD`(ルートの外でもよい。読むのは `HEAD` という名前の
//!   ふつうのファイル 1 つだけ)
//!
//! `.git` と `HEAD` がシンボリックリンクなら辿らない。開くときは `O_NOFOLLOW`・`O_NONBLOCK`(FIFO で止まらない)で開き、
//! 開いた記述子がふつうのファイルかを確かめてから、上限([`MAX_HEAD_BYTES`])の 1 バイト先まで読む(超えたら読まない)。

use std::fs::{self, File, OpenOptions};
use std::io::Read;
use std::os::unix::fs::OpenOptionsExt;
use std::path::{Path, PathBuf};

use arin_core::git::{MAX_DOTGIT_FILE_BYTES, MAX_HEAD_BYTES, gitdir_from_file};
use arin_core::ports::git::GitInfoPort;

const DOT_GIT: &str = ".git";
const HEAD: &str = "HEAD";

/// ファイルシステムから HEAD を読む。
#[derive(Debug, Default, Clone, Copy)]
pub struct FsGitInfo;

impl FsGitInfo {
    #[must_use]
    pub fn new() -> Self {
        Self
    }
}

impl GitInfoPort for FsGitInfo {
    fn read_head(&self, root: &Path) -> Option<Vec<u8>> {
        let git_dir = git_dir(root)?;
        read_regular(&git_dir.join(HEAD), MAX_HEAD_BYTES)
    }
}

/// HEAD のあるフォルダ。`.git` がフォルダならそれ、ふつうのファイルなら `gitdir:` の先(相対ならルートから)。
fn git_dir(root: &Path) -> Option<PathBuf> {
    let dot_git = root.join(DOT_GIT);
    let meta = fs::symlink_metadata(&dot_git).ok()?;
    if meta.is_dir() {
        return Some(dot_git);
    }
    if !meta.is_file() {
        return None;
    }
    let target = gitdir_from_file(&read_regular(&dot_git, MAX_DOTGIT_FILE_BYTES)?)?;
    Some(if target.is_absolute() {
        target
    } else {
        root.join(target)
    })
}

/// ふつうのファイルを `limit` バイトまで読む。リンク・フォルダ・FIFO などと、`limit` を超えるものは `None`。
fn read_regular(path: &Path, limit: usize) -> Option<Vec<u8>> {
    let file: File = OpenOptions::new()
        .read(true)
        .custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK | libc::O_CLOEXEC)
        .open(path)
        .ok()?;
    if !file.metadata().ok()?.is_file() {
        return None;
    }
    let mut content = Vec::new();
    let cap = u64::try_from(limit).ok()?.saturating_add(1);
    file.take(cap).read_to_end(&mut content).ok()?;
    (content.len() <= limit).then_some(content)
}
