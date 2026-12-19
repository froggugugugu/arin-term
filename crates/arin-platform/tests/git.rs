//! HEAD を読む口の結合テスト(`arin_platform::git::FsGitInfo`)。FR-011、計画書 T57e。
//!
//! - 一時フォルダに `.git/HEAD`・worktree の `.git` ファイルを置いて読む(git は実行しない)
//! - 読むだけで `.git` の中の更新時刻が変わらないこと、HEAD 以外・ふつうのファイル以外を読まないことを確かめる
//! - フォルダは `std::env::temp_dir()` の下に作り、抜けるときに自分が作ったものだけを消す

use std::ffi::CString;
use std::fs;
use std::os::unix::ffi::OsStrExt;
use std::os::unix::fs::symlink;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::{Duration, SystemTime};

use arin_core::git::{MAX_DOTGIT_FILE_BYTES, MAX_HEAD_BYTES, branch_from_head};
use arin_core::ports::git::GitInfoPort;
use arin_platform::git::FsGitInfo;

static NEXT: AtomicUsize = AtomicUsize::new(0);

struct TempDir(PathBuf);

impl TempDir {
    fn new(name: &str) -> Self {
        let base = std::env::temp_dir();
        let n = NEXT.fetch_add(1, Ordering::Relaxed);
        let dir = base.join(format!(
            "arin-platform-git-{name}-{}-{n}",
            std::process::id()
        ));
        assert!(dir.starts_with(&base), "一時領域の外を使おうとした");
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir(&dir).expect("一時フォルダを作れなかった");
        Self(fs::canonicalize(&dir).expect("一時フォルダの実パスを取れなかった"))
    }

    fn path(&self) -> &Path {
        &self.0
    }

    fn write(&self, rel: &str, content: &[u8]) -> PathBuf {
        let p = self.0.join(rel);
        fs::create_dir_all(p.parent().unwrap()).unwrap();
        fs::write(&p, content).unwrap();
        p
    }
}

impl Drop for TempDir {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn branch(root: &Path) -> Option<String> {
    FsGitInfo::new()
        .read_head(root)
        .and_then(|head| branch_from_head(&head))
}

fn mtime(path: &Path) -> SystemTime {
    fs::metadata(path).unwrap().modified().unwrap()
}

#[test]
fn git_のフォルダの_head_を読む() {
    let dir = TempDir::new("plain");
    dir.write(".git/HEAD", b"ref: refs/heads/main\n");
    assert_eq!(branch(dir.path()).as_deref(), Some("main"));
}

#[test]
fn git_でなければ読まない() {
    let dir = TempDir::new("none");
    assert_eq!(FsGitInfo::new().read_head(dir.path()), None);
    assert_eq!(
        FsGitInfo::new().read_head(&dir.path().join("missing")),
        None,
        "ルートが無い"
    );
}

#[test]
fn worktree_の_git_ファイルは_gitdir_の先の_head_を読む() {
    let main = TempDir::new("main");
    main.write(".git/HEAD", b"ref: refs/heads/main\n");
    let gitdir = main.write(".git/worktrees/feature/HEAD", b"ref: refs/heads/feature\n");
    let gitdir = gitdir.parent().unwrap();

    let worktree = TempDir::new("worktree");
    worktree.write(".git", format!("gitdir: {}\n", gitdir.display()).as_bytes());
    assert_eq!(branch(worktree.path()).as_deref(), Some("feature"));

    // 相対パスはルートからの相対
    let nested = TempDir::new("nested");
    nested.write("repo/.git/worktrees/w/HEAD", b"ref: refs/heads/w\n");
    nested.write("w/.git", b"gitdir: ../repo/.git/worktrees/w\n");
    assert_eq!(branch(&nested.path().join("w")).as_deref(), Some("w"));
}

#[test]
fn 切り離した_head_は短いハッシュ() {
    let dir = TempDir::new("detached");
    dir.write(".git/HEAD", b"0123456789abcdef0123456789abcdef01234567\n");
    assert_eq!(branch(dir.path()).as_deref(), Some("0123456"));
}

#[test]
fn 読むだけで_git_の中の更新時刻が変わらない() {
    let dir = TempDir::new("mtime");
    let head = dir.write(".git/HEAD", b"ref: refs/heads/main\n");
    let git = dir.path().join(".git");
    let past = SystemTime::now() - Duration::from_secs(3600);
    fs::File::options()
        .write(true)
        .open(&head)
        .unwrap()
        .set_modified(past)
        .unwrap();
    let (head_before, git_before) = (mtime(&head), mtime(&git));

    for _ in 0..3 {
        assert_eq!(branch(dir.path()).as_deref(), Some("main"));
    }

    assert_eq!(mtime(&head), head_before);
    assert_eq!(mtime(&git), git_before);
    let names: Vec<_> = fs::read_dir(&git)
        .unwrap()
        .map(|e| e.unwrap().file_name())
        .collect();
    assert_eq!(names, vec!["HEAD"], "ほかのファイルを作っていない");
}

#[test]
fn 大きすぎる_head_と_git_ファイルは読まない() {
    let dir = TempDir::new("big");
    dir.write(".git/HEAD", &vec![b'a'; MAX_HEAD_BYTES + 1]);
    assert_eq!(FsGitInfo::new().read_head(dir.path()), None);

    let wt = TempDir::new("bigfile");
    let mut content = b"gitdir: ".to_vec();
    content.extend(vec![b'a'; MAX_DOTGIT_FILE_BYTES]);
    wt.write(".git", &content);
    assert_eq!(FsGitInfo::new().read_head(wt.path()), None);
}

#[test]
fn シンボリックリンクの_head_と_git_は辿らない() {
    let target = TempDir::new("target");
    let real = target.write("HEAD", b"ref: refs/heads/secret\n");

    let dir = TempDir::new("linkhead");
    fs::create_dir(dir.path().join(".git")).unwrap();
    symlink(&real, dir.path().join(".git/HEAD")).unwrap();
    assert_eq!(
        FsGitInfo::new().read_head(dir.path()),
        None,
        "HEAD がリンク"
    );

    let other = TempDir::new("linkgit");
    target.write("repo/HEAD", b"ref: refs/heads/main\n");
    symlink(target.path().join("repo"), other.path().join(".git")).unwrap();
    assert_eq!(
        FsGitInfo::new().read_head(other.path()),
        None,
        ".git がリンク"
    );
}

#[test]
fn ふつうのファイルでない_head_は読まない() {
    // フォルダ
    let dir = TempDir::new("dirhead");
    fs::create_dir_all(dir.path().join(".git/HEAD")).unwrap();
    assert_eq!(FsGitInfo::new().read_head(dir.path()), None);

    // FIFO(開くと止まりうる。止まらずに None を返す)
    let fifo = TempDir::new("fifo");
    fs::create_dir(fifo.path().join(".git")).unwrap();
    let path = CString::new(fifo.path().join(".git/HEAD").as_os_str().as_bytes()).unwrap();
    // SAFETY: 終端つきの C 文字列を渡す。
    assert_eq!(unsafe { libc::mkfifo(path.as_ptr(), 0o600) }, 0);
    assert_eq!(FsGitInfo::new().read_head(fifo.path()), None);
}

#[test]
fn gitdir_の先の_head_という名前のファイル以外は読まない() {
    // gitdir が直接ファイルを指す(HEAD を読みにいくので、そのファイルは読まない)
    let target = TempDir::new("gdtarget");
    let secret = target.write("secret.txt", b"ref: refs/heads/leak\n");
    let wt = TempDir::new("gdfile");
    wt.write(".git", format!("gitdir: {}\n", secret.display()).as_bytes());
    assert_eq!(FsGitInfo::new().read_head(wt.path()), None);
}
