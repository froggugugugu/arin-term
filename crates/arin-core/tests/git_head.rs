//! `.git/HEAD` と worktree の `.git` ファイルの解釈(`arin_core::git`)。FR-011、計画書 T57e。
//!
//! 読むのは `arin-platform`(`FsGitInfo`)。ここは読んだバイト列からカードに出す名前を作るだけ。

use std::path::PathBuf;

use arin_core::git::{
    MAX_BRANCH_BYTES, MAX_HEAD_BYTES, SHORT_HASH_LEN, branch_from_head, gitdir_from_file,
};

#[test]
fn ブランチを指す_head_はブランチ名() {
    assert_eq!(
        branch_from_head(b"ref: refs/heads/main\n").as_deref(),
        Some("main")
    );
    assert_eq!(
        branch_from_head(b"ref: refs/heads/feat/m6-polish\n").as_deref(),
        Some("feat/m6-polish"),
        "/ を含む名前"
    );
    assert_eq!(
        branch_from_head("ref: refs/heads/作業\n".as_bytes()).as_deref(),
        Some("作業"),
        "日本語の名前"
    );
    assert_eq!(
        branch_from_head(b"ref: refs/heads/main").as_deref(),
        Some("main"),
        "末尾の改行が無くてもよい"
    );
    assert_eq!(
        branch_from_head(b"ref: refs/heads/main\r\n").as_deref(),
        Some("main"),
        "CRLF"
    );
}

#[test]
fn 切り離した_head_は短いハッシュ() {
    let sha1 = "0123456789abcdef0123456789abcdef01234567";
    assert_eq!(
        branch_from_head(format!("{sha1}\n").as_bytes()).as_deref(),
        Some(&sha1[..SHORT_HASH_LEN])
    );
    let sha256 = "a".repeat(64);
    assert_eq!(
        branch_from_head(sha256.as_bytes()).as_deref(),
        Some(&sha256[..SHORT_HASH_LEN])
    );
}

#[test]
fn 壊れた中身は出さない() {
    for content in [
        &b""[..],
        b"\n",
        b"ref: refs/heads/\n",
        b"ref: refs/tags/v1\n",
        b"ref: refs/remotes/origin/main\n",
        b"ref:refs/heads/main\n",
        b"garbage\n",
        b"0123456789abcdef0123456789abcdef0123456\n", // 39 桁
        b"0123456789ABCDEF0123456789ABCDEF01234567\n", // 大文字
        b"ref: refs/heads/main\nextra\n",
        b"\xff\xfe",
    ] {
        assert_eq!(
            branch_from_head(content),
            None,
            "{:?}",
            String::from_utf8_lossy(content)
        );
    }
}

#[test]
fn 制御文字を含む名前は出さない() {
    assert_eq!(branch_from_head(b"ref: refs/heads/a\x1bb\n"), None);
    assert_eq!(branch_from_head(b"ref: refs/heads/a\tb\n"), None);
    assert_eq!(
        branch_from_head("ref: refs/heads/a\u{7f}b\n".as_bytes()),
        None
    );
    assert_eq!(
        branch_from_head("ref: refs/heads/a\u{202e}b\n".as_bytes()),
        None,
        "書字方向の制御"
    );
}

#[test]
fn 長すぎる名前と大きすぎる中身は出さない() {
    let ok = "x".repeat(MAX_BRANCH_BYTES);
    assert_eq!(
        branch_from_head(format!("ref: refs/heads/{ok}\n").as_bytes()).as_deref(),
        Some(ok.as_str())
    );
    let long = "x".repeat(MAX_BRANCH_BYTES + 1);
    assert_eq!(
        branch_from_head(format!("ref: refs/heads/{long}\n").as_bytes()),
        None
    );
    assert_eq!(branch_from_head(&vec![b'a'; MAX_HEAD_BYTES + 1]), None);
}

#[test]
fn worktree_の_git_ファイルは_gitdir_の先() {
    assert_eq!(
        gitdir_from_file(b"gitdir: /Users/me/dev/app/.git/worktrees/feature\n"),
        Some(PathBuf::from("/Users/me/dev/app/.git/worktrees/feature"))
    );
    assert_eq!(
        gitdir_from_file(b"gitdir: ../app/.git/worktrees/x"),
        Some(PathBuf::from("../app/.git/worktrees/x")),
        "相対パスはそのまま(ルートからの相対は読む側が解く)"
    );
    assert_eq!(
        gitdir_from_file("gitdir: /Users/me/開発/.git\r\n".as_bytes()),
        Some(PathBuf::from("/Users/me/開発/.git"))
    );
}

#[test]
fn 壊れた_git_ファイルは読まない() {
    for content in [
        &b""[..],
        b"gitdir:\n",
        b"gitdir: \n",
        b"gitdir:/x\n",
        b"something else\n",
        b"gitdir: /a\nmore\n",
        b"gitdir: /a\x00b\n",
        b"\xff",
    ] {
        assert_eq!(
            gitdir_from_file(content),
            None,
            "{:?}",
            String::from_utf8_lossy(content)
        );
    }
}
