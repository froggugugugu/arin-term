//! ターミナルとエディタの本文のフォントの種類(T56a。ADR-027 の 3)。入出力はしない。
//!
//! 設定画面の入力欄の文字列を検査して、保存する名前(`state.json` の `ui.terminalFontFamily`)にする。
//! 画面はこの名前を引用符で囲み、既定の等幅の並びの前に置いて CSS の `font-family` にする(無い名前なら次の候補に落ちる)。
//! そのため、CSS の文字列を壊しうる文字(引用符・`\`・`;`・`{}`・`()`・`,`・`<>`・`/`・`*`)と、表示できない文字
//! (`text::is_hidden_or_control`。改行を含む)を拒む。

use thiserror::Error;

use crate::text::is_hidden_or_control;

/// フォント名の長さの上限(文字数。【仮定】表示名・タブ名と同じ 100)。
pub const MAX_FONT_FAMILY_CHARS: usize = 100;

/// CSS の文字列を壊しうる文字。`(` を拒むので `url(` なども通らない。`,` は 2 つめのフォントにされるので拒む。
const FORBIDDEN: &[char] = &[
    ';', '{', '}', '"', '\'', '\\', '(', ')', ',', '<', '>', '/', '*',
];

/// フォント名を受け付けなかった理由(画面にそのまま出す文)。
#[derive(Debug, Clone, PartialEq, Eq, Error)]
pub enum FontFamilyError {
    /// 長すぎる。
    #[error("フォント名は {max} 文字までです")]
    TooLong {
        /// 上限の文字数。
        max: usize,
    },
    /// 使えない文字を含む。
    #[error("フォント名に使えない文字があります(引用符・; {{ }} ( ) , / \\ などと改行)")]
    Forbidden,
}

/// 入力の文字列を検査する。前後の空白を除いて空なら `Ok(None)`(既定のフォント)、通れば `Ok(Some(名前))`。
///
/// # Errors
///
/// 長すぎる(`TooLong`)・使えない文字を含む(`Forbidden`)とき。
pub fn parse_font_family(input: &str) -> Result<Option<String>, FontFamilyError> {
    let name = input.trim();
    if name.is_empty() {
        return Ok(None);
    }
    if name.chars().count() > MAX_FONT_FAMILY_CHARS {
        return Err(FontFamilyError::TooLong {
            max: MAX_FONT_FAMILY_CHARS,
        });
    }
    if name
        .chars()
        .any(|c| is_hidden_or_control(c) || FORBIDDEN.contains(&c))
    {
        return Err(FontFamilyError::Forbidden);
    }
    Ok(Some(name.to_owned()))
}
