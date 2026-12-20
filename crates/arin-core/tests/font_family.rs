//! フォントの種類の検査(T56a。ADR-027 の 3)。

use arin_core::layout::font_family::{FontFamilyError, MAX_FONT_FAMILY_CHARS, parse_font_family};

#[test]
fn 空と空白だけは既定() {
    assert_eq!(parse_font_family(""), Ok(None));
    assert_eq!(parse_font_family("   \u{3000}"), Ok(None));
}

#[test]
fn ふつうの名前は前後の空白を除いて通す() {
    for (input, expected) in [
        ("Menlo", "Menlo"),
        ("  SF Mono ", "SF Mono"),
        ("JetBrains Mono NL", "JetBrains Mono NL"),
        ("Osaka-Mono", "Osaka-Mono"),
        ("ヒラギノ角ゴシック W3", "ヒラギノ角ゴシック W3"),
        ("Fira_Code 2.0", "Fira_Code 2.0"),
    ] {
        assert_eq!(
            parse_font_family(input),
            Ok(Some(expected.to_owned())),
            "{input}"
        );
    }
}

#[test]
fn 長さは_100_文字まで() {
    let ok = "あ".repeat(MAX_FONT_FAMILY_CHARS);
    assert_eq!(parse_font_family(&ok), Ok(Some(ok.clone())));
    let long = "a".repeat(MAX_FONT_FAMILY_CHARS + 1);
    assert_eq!(
        parse_font_family(&long),
        Err(FontFamilyError::TooLong {
            max: MAX_FONT_FAMILY_CHARS
        })
    );
}

#[test]
fn css_を壊しうる文字と表示できない文字は拒む() {
    for input in [
        "Menlo;",
        "a{b}",
        "\"Menlo\"",
        "'Menlo'",
        "Men\\lo",
        "url(x)",
        "Menlo, Monaco",
        "<style>",
        "a/*b*/",
        "Men\nlo",
        "Men\tlo",
        "Men\u{202e}lo",
        "Men\u{200b}lo",
        "Men\u{7f}lo",
    ] {
        assert_eq!(
            parse_font_family(input),
            Err(FontFamilyError::Forbidden),
            "{input:?}"
        );
    }
}

#[test]
fn 理由の文は画面に出せる() {
    assert_eq!(
        FontFamilyError::TooLong { max: 100 }.to_string(),
        "フォント名は 100 文字までです"
    );
    assert!(
        FontFamilyError::Forbidden
            .to_string()
            .starts_with("フォント名に使えない文字")
    );
}
