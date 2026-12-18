//! git のリポジトリの HEAD の解釈(FR-011、計画書 T57e、設計書 §5.3 の `GitInfoPort`)。
//!
//! git のコマンドは実行しない。読むのは `arin-platform` の `FsGitInfo` で、ここは読んだバイト列から
//! カードに出す名前を作るだけ(入出力をしない)。
//!
//! - `.git/HEAD` が `ref: refs/heads/<名前>` ならブランチ名
//! - 切り離した HEAD(40 桁か 64 桁の小文字の 16 進)なら先頭 [`SHORT_HASH_LEN`] 桁
//! - それ以外(タグ・リモートを指す・壊れた中身・制御文字・長すぎる)は出さない
//! - worktree の `.git` はファイルで、中身は `gitdir: <パス>`。そのパスの下の `HEAD` を読む([`gitdir_from_file`])

use std::path::PathBuf;

/// 読む HEAD の大きさの上限(バイト)。ふつうは 50 バイトに満たない。
pub const MAX_HEAD_BYTES: usize = 1024;

/// 読む worktree の `.git` ファイルの大きさの上限(バイト)。
pub const MAX_DOTGIT_FILE_BYTES: usize = 4096;

/// 出すブランチ名の長さの上限(UTF-8 のバイト)。超えたら出さない。
pub const MAX_BRANCH_BYTES: usize = 255;

/// 切り離した HEAD で出すハッシュの桁数。
pub const SHORT_HASH_LEN: usize = 7;

const HEAD_REF_PREFIX: &str = "ref: refs/heads/";
const GITDIR_PREFIX: &str = "gitdir: ";

/// HEAD の中身からカードに出す名前を作る。出さないときは `None`。
#[must_use]
pub fn branch_from_head(content: &[u8]) -> Option<String> {
    if content.len() > MAX_HEAD_BYTES {
        return None;
    }
    let line = single_line(content)?;
    if let Some(name) = line.strip_prefix(HEAD_REF_PREFIX) {
        return (!name.is_empty() && name.len() <= MAX_BRANCH_BYTES && is_displayable(name))
            .then(|| name.to_owned());
    }
    let is_hash = matches!(line.len(), 40 | 64)
        && line
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b));
    is_hash.then(|| line[..SHORT_HASH_LEN].to_owned())
}

/// worktree の `.git` ファイルの中身から、`gitdir:` の先のパスを取り出す(相対パスはそのまま。ルートからの相対として
/// 読む側が解く)。壊れていれば `None`。
#[must_use]
pub fn gitdir_from_file(content: &[u8]) -> Option<PathBuf> {
    if content.len() > MAX_DOTGIT_FILE_BYTES {
        return None;
    }
    let line = single_line(content)?;
    let path = line.strip_prefix(GITDIR_PREFIX)?;
    (!path.trim().is_empty() && !path.contains('\0') && is_displayable(path))
        .then(|| PathBuf::from(path))
}

/// UTF-8 の 1 行(末尾の `\n`・`\r\n` は 1 つだけ除く)。2 行以上・UTF-8 でなければ `None`。
fn single_line(content: &[u8]) -> Option<&str> {
    let text = std::str::from_utf8(content).ok()?;
    let line = text
        .strip_suffix("\r\n")
        .or_else(|| text.strip_suffix('\n'))
        .unwrap_or(text);
    (!line.is_empty() && !line.contains(['\n', '\r'])).then_some(line)
}

/// 制御文字と、見た目を変える書式の文字(書字方向の制御・幅の無い文字)を含まない。
fn is_displayable(text: &str) -> bool {
    !text.chars().any(|c| {
        c.is_control()
            || matches!(c, '\u{200b}'..='\u{200f}' | '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}' | '\u{feff}')
    })
}
