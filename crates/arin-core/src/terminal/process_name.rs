//! タブ名に出す前面のプロセス名の整え方(FR-046、計画書 T57c)。
//!
//! 名前は OS から読んだ外の文字列なので、表示できない文字(制御文字と書字方向の制御・幅の無い文字。`text`)を除き、前後の空白を除き、文字数の上限で切る。空なら出さない。
//! 画面は文字として出すだけ(HTML として解釈させない)。

/// プロセス名の文字数の上限(macOS の `proc_name` は 32 バイトまでなので、ふつうは届かない)。
pub const MAX_PROCESS_NAME_CHARS: usize = 64;

use crate::text::is_hidden_or_control;

/// 読んだプロセス名を表示できる形にする。何も残らなければ `None`。
#[must_use]
pub fn sanitize_process_name(raw: &str) -> Option<String> {
    let cleaned: String = raw.chars().filter(|&c| !is_hidden_or_control(c)).collect();
    let trimmed: String = cleaned
        .trim()
        .chars()
        .take(MAX_PROCESS_NAME_CHARS)
        .collect();
    let trimmed = trimmed.trim_end();
    (!trimmed.is_empty()).then(|| trimmed.to_owned())
}
