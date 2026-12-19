//! 画面に文字として出す外の文字列・入力の文字列の、表示できる文字の判定(ブランチ名・前面のプロセス名・
//! プロジェクトの表示名・タブ名で共通)。
//!
//! 表示できないのは、制御文字(C0・DEL・C1)と、見た目の並びや行を変える書式の文字(書字方向の制御
//! U+200E・200F・202A〜202E・2066〜2069、幅の無い文字 U+200B〜200D・FEFF、行・段落の区切り U+2028・2029)。

/// 表示できない文字(制御文字か、見た目を変える書式の文字)か。
#[must_use]
pub const fn is_hidden_or_control(c: char) -> bool {
    c.is_control()
        || matches!(
            c,
            '\u{200b}'..='\u{200f}'
                | '\u{202a}'..='\u{202e}'
                | '\u{2066}'..='\u{2069}'
                | '\u{2028}'
                | '\u{2029}'
                | '\u{feff}'
        )
}

/// 表示できない文字を 1 つも含まないか。
#[must_use]
pub fn is_displayable(text: &str) -> bool {
    !text.chars().any(is_hidden_or_control)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn 制御文字と書式の文字を見分ける() {
        for c in [
            '\n', '\u{7f}', '\u{85}', '\u{200b}', '\u{200d}', '\u{200f}', '\u{202e}', '\u{2066}',
            '\u{2069}', '\u{2028}', '\u{2029}', '\u{feff}',
        ] {
            assert!(is_hidden_or_control(c), "{c:?}");
        }
        for c in ['a', 'あ', ' ', '\u{3000}', '😀', '<'] {
            assert!(!is_hidden_or_control(c), "{c:?}");
        }
        assert!(is_displayable("feature/日本語"));
        assert!(!is_displayable("a\u{202e}b"));
    }
}
