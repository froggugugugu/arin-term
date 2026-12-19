//! ターミナルの URL をブラウザで開く前の検査(T61b。ADR-025)。

use arin_core::web_url::{MAX_WEB_URL_BYTES, WebUrlRejection, check_web_url};

#[test]
fn http_と_https_のふつうの_url_は通す() {
    for ok in [
        "https://example.com",
        "https://example.com/",
        "http://example.com/a?b=c",
        "https://example.com/a?b=c#frag",
        "HTTPS://Example.COM/Path",
        "https://example.com:8443/a",
        "http://localhost:3000/",
        "http://127.0.0.1:8080/x",
        "http://[::1]:8080/",
        "https://en.wikipedia.org/wiki/Foo_(bar)",
        "https://example.com/%E6%97%A5%E6%9C%AC",
        "https://example.com/a;b,c!d$e&f'g*h+i=j~k",
    ] {
        assert_eq!(check_web_url(ok), Ok(()), "{ok}");
    }
}

#[test]
fn http_と_https_のほかのスキームは拒む() {
    for bad in [
        "file:///etc/passwd",
        "javascript:alert(1)",
        "JavaScript:alert(1)",
        "data:text/html,<b>x</b>",
        "ftp://example.com/",
        "vscode://file/a",
        "x-apple.systempreferences:",
        "mailto:a@example.com",
        "httpx://example.com",
        "example.com",
        "",
    ] {
        assert_eq!(check_web_url(bad), Err(WebUrlRejection::Scheme), "{bad}");
    }
}

#[test]
fn スラッシュ_2_つが無いものとホストが無いものは拒む() {
    assert_eq!(
        check_web_url("https:example.com"),
        Err(WebUrlRejection::NoHost)
    );
    assert_eq!(
        check_web_url("https:/example.com"),
        Err(WebUrlRejection::NoHost)
    );
    assert_eq!(check_web_url("https://"), Err(WebUrlRejection::NoHost));
    assert_eq!(check_web_url("https:///a"), Err(WebUrlRejection::NoHost));
    assert_eq!(
        check_web_url("https://:8080/"),
        Err(WebUrlRejection::NoHost)
    );
    assert_eq!(check_web_url("https://?a"), Err(WebUrlRejection::NoHost));
    assert_eq!(check_web_url("http://[]/"), Err(WebUrlRejection::NoHost));
}

#[test]
fn ユーザー名とパスワードを含むものは拒む() {
    for bad in [
        "https://user:pass@example.com/",
        "https://user@example.com/",
        "https://@example.com/",
        "https://good.example@evil.example/",
        "http://a.example\\@b.example/",
    ] {
        assert!(
            matches!(
                check_web_url(bad),
                Err(WebUrlRejection::UserInfo | WebUrlRejection::Malformed)
            ),
            "{bad}"
        );
    }
    assert_eq!(
        check_web_url("https://user:pass@example.com/"),
        Err(WebUrlRejection::UserInfo)
    );
    // パスやクエリの中の @ はユーザー名ではない
    assert_eq!(check_web_url("https://example.com/@user"), Ok(()));
    assert_eq!(check_web_url("https://example.com/?to=a@b"), Ok(()));
}

#[test]
fn 長さは上限まで通し超えたら拒む() {
    let head = "https://example.com/";
    let at_limit = format!("{head}{}", "a".repeat(MAX_WEB_URL_BYTES - head.len()));
    assert_eq!(at_limit.len(), MAX_WEB_URL_BYTES);
    assert_eq!(check_web_url(&at_limit), Ok(()));
    let over = format!("{at_limit}a");
    assert_eq!(check_web_url(&over), Err(WebUrlRejection::TooLong));
}

#[test]
fn 空白と制御文字と書式の文字を含むものは拒む() {
    for bad in [
        "https://example.com/a b",
        "https://example.com/a\tb",
        "https://example.com/a\nb",
        "https://example.com/\u{7f}",
        "https://example.com/\u{85}",
        "https://exa\u{200b}mple.com/",
        "https://example.com/\u{202e}gpj.exe",
        "https://example.com/\u{2066}",
        "https://example.com/\u{feff}",
        "https://example.com/\u{3000}",
        " https://example.com/",
    ] {
        assert_eq!(check_web_url(bad), Err(WebUrlRejection::Hidden), "{bad:?}");
    }
}

#[test]
fn ascii_でない文字を含むものは拒む() {
    // 見た目の似た文字のホスト(同形異字)を避けるため、百分率符号化か punycode の形だけを通す【仮定】
    assert_eq!(
        check_web_url("https://exаmple.com/"),
        Err(WebUrlRejection::NonAscii)
    );
    assert_eq!(
        check_web_url("https://example.com/日本"),
        Err(WebUrlRejection::NonAscii)
    );
    assert_eq!(check_web_url("https://xn--wgv71a.jp/"), Ok(()));
}

#[test]
fn url_に使えない記号とおかしなポートは拒む() {
    for bad in [
        "https://example.com/<script>",
        "https://example.com/\"",
        "https://example.com/a\\b",
        "https://example.com/`",
        "https://example.com/{a}",
        "https://example.com/a|b",
        "https://example.com/a^b",
        "https://exa_mple.com/",
        "https://example.com:80a/",
        "https://example.com:/",
        "https://example.com:999999/",
        "http://[::1/",
        "http://[::1]x/",
        "http://[zz]/",
    ] {
        assert_eq!(check_web_url(bad), Err(WebUrlRejection::Malformed), "{bad}");
    }
}

#[test]
fn 理由の文言は短く_url_を含まない() {
    for reason in [
        WebUrlRejection::TooLong,
        WebUrlRejection::Hidden,
        WebUrlRejection::NonAscii,
        WebUrlRejection::Scheme,
        WebUrlRejection::NoHost,
        WebUrlRejection::UserInfo,
        WebUrlRejection::Malformed,
    ] {
        let text = reason.message();
        assert!(!text.is_empty() && text.chars().count() <= 40, "{text}");
        assert!(!text.contains("://"), "{text}");
    }
}

#[test]
fn ホストの長さとラベルの長さと空のラベルを制限する() {
    // ホストは 253 バイトまで、点で区切った各ラベルは 63 バイトまで(札でホストを切らずに見せるため)
    let label63 = "a".repeat(63);
    assert_eq!(check_web_url(&format!("https://{label63}.com/")), Ok(()));
    let label64 = "a".repeat(64);
    assert_eq!(
        check_web_url(&format!("https://{label64}.com/")),
        Err(WebUrlRejection::Malformed)
    );
    // 63 + 1 + 63 + 1 + 63 + 1 + 61 = 253
    let host253 = format!("{label63}.{label63}.{label63}.{}", "b".repeat(61));
    assert_eq!(host253.len(), 253);
    assert_eq!(check_web_url(&format!("https://{host253}/")), Ok(()));
    assert_eq!(check_web_url(&format!("https://{host253}:8080/")), Ok(()));
    let host254 = format!("{label63}.{label63}.{label63}.{}", "b".repeat(62));
    assert_eq!(
        check_web_url(&format!("https://{host254}/")),
        Err(WebUrlRejection::Malformed)
    );
    for bad in [
        "https://example..com/",
        "https://.example.com/",
        "https://example.com./",
        "https://./",
    ] {
        assert_eq!(check_web_url(bad), Err(WebUrlRejection::Malformed), "{bad}");
    }
    // IPv6 はラベルの規則の外
    assert_eq!(check_web_url("http://[::1]:8080/"), Ok(()));
}
