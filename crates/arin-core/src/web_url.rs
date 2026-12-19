//! ターミナルの URL を既定のブラウザで開く前の検査(T61b。ADR-025)。
//!
//! 画面は本人が ⌘クリックした URL の文字列を渡すだけで、開いてよいかはここで決める。通すのは次をすべて満たすものだけ:
//!
//! - 長さが [`MAX_WEB_URL_BYTES`] バイトまで【仮定】
//! - 空白・制御文字・書字方向の制御・幅の無い文字([`crate::text::is_hidden_or_control`])を含まない
//! - ASCII だけ(見た目の似た文字のホスト=同形異字を避ける。日本語のパスや IDN は百分率符号化・punycode の形で通る)【仮定】
//! - スキームが `http` か `https`(大文字・小文字は問わない)で、続けて `//`
//! - ホストがある。ユーザー名・パスワード(`user:pass@`)を含まない
//! - URL に使えない記号(`<>"\`{}|^` と `\`)を含まない。ポートは数字(65535 まで)
//! - ホスト名は 253 バイトまで、点で区切った各ラベルは 63 バイトまでで空のラベルが無い(IPv6 の `[…]` は除く)
//!
//! 解析は最小限の自前のもの(依存を足さない)。正規化はしない(通した文字列をそのまま OS に渡す)。

/// 開いてよい URL の長さの上限(バイト)【仮定】。
pub const MAX_WEB_URL_BYTES: usize = 2048;

/// ホスト名の長さの上限(バイト。DNS の名前の上限)。
pub const MAX_HOST_BYTES: usize = 253;

/// ホスト名のラベル(点で区切った各部分)の長さの上限(バイト。DNS のラベルの上限)。
pub const MAX_LABEL_BYTES: usize = 63;

/// 開かなかった理由。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum WebUrlRejection {
    /// 長すぎる。
    TooLong,
    /// 空白・制御文字・見た目を変える書式の文字を含む。
    Hidden,
    /// ASCII でない文字を含む。
    NonAscii,
    /// `http`・`https` ではない。
    Scheme,
    /// ホストが無い。
    NoHost,
    /// ユーザー名・パスワードを含む。
    UserInfo,
    /// URL の形になっていない。
    Malformed,
}

impl WebUrlRejection {
    /// 知らせに出す短い文。URL そのものは載せない(長い・見えない文字を含むことがある)。
    #[must_use]
    pub const fn message(self) -> &'static str {
        match self {
            Self::TooLong => "URL が長すぎるため開きませんでした",
            Self::Hidden => "URL に空白や見えない文字が含まれるため開きませんでした",
            Self::NonAscii => "URL に英数字以外の文字が含まれるため開きませんでした",
            Self::Scheme => "http・https のほかの URL は開きません",
            Self::NoHost => "URL にホスト名が無いため開きませんでした",
            Self::UserInfo => "ユーザー名やパスワードを含む URL は開きません",
            Self::Malformed => "URL の形が正しくないため開きませんでした",
        }
    }
}

/// URL を既定のブラウザで開いてよいかを確かめる。
///
/// # Errors
///
/// 開いてはいけない理由([`WebUrlRejection`])。
pub fn check_web_url(url: &str) -> Result<(), WebUrlRejection> {
    if url.len() > MAX_WEB_URL_BYTES {
        return Err(WebUrlRejection::TooLong);
    }
    if url
        .chars()
        .any(|c| c.is_whitespace() || crate::text::is_hidden_or_control(c))
    {
        return Err(WebUrlRejection::Hidden);
    }
    if !url.is_ascii() {
        return Err(WebUrlRejection::NonAscii);
    }
    let rest = strip_scheme(url).ok_or(WebUrlRejection::Scheme)?;
    let rest = rest.strip_prefix("//").ok_or(WebUrlRejection::NoHost)?;
    if url.bytes().any(|b| {
        matches!(
            b,
            b'<' | b'>' | b'"' | b'\\' | b'`' | b'{' | b'}' | b'|' | b'^'
        )
    }) {
        return Err(WebUrlRejection::Malformed);
    }
    let end = rest.find(['/', '?', '#']).unwrap_or(rest.len());
    let authority = &rest[..end];
    if authority.contains('@') {
        return Err(WebUrlRejection::UserInfo);
    }
    check_authority(authority)
}

/// `http:`・`https:`(大文字・小文字は問わない)を外した残り。ほかのスキームなら `None`。
fn strip_scheme(url: &str) -> Option<&str> {
    let colon = url.find(':')?;
    let scheme = &url[..colon];
    (scheme.eq_ignore_ascii_case("http") || scheme.eq_ignore_ascii_case("https"))
        .then(|| &url[colon + 1..])
}

/// ホスト名の長さ([`MAX_HOST_BYTES`] まで)とラベル(点で区切った各部分。[`MAX_LABEL_BYTES`] まで、空は不可)。
/// ホバーの札はホストを切らずに見せるので、見せきれないほど長いホストを通さない(ADR-025)。
fn host_labels_ok(host: &str) -> bool {
    host.len() <= MAX_HOST_BYTES
        && host
            .split('.')
            .all(|label| !label.is_empty() && label.len() <= MAX_LABEL_BYTES)
}

/// ホストとポート(`host`、`host:port`、`[v6]`、`[v6]:port`)。
fn check_authority(authority: &str) -> Result<(), WebUrlRejection> {
    let (host, port) = if let Some(inner) = authority.strip_prefix('[') {
        let close = inner.find(']').ok_or(WebUrlRejection::Malformed)?;
        let host = &inner[..close];
        let after = &inner[close + 1..];
        let port = match after.strip_prefix(':') {
            Some(port) => Some(port),
            None if after.is_empty() => None,
            None => return Err(WebUrlRejection::Malformed),
        };
        if host.is_empty() {
            return Err(WebUrlRejection::NoHost);
        }
        if !host
            .bytes()
            .all(|b| b.is_ascii_hexdigit() || matches!(b, b':' | b'.'))
        {
            return Err(WebUrlRejection::Malformed);
        }
        (host, port)
    } else {
        match authority.split_once(':') {
            Some((host, port)) => (host, Some(port)),
            None => (authority, None),
        }
    };
    if host.is_empty() {
        return Err(WebUrlRejection::NoHost);
    }
    if !authority.starts_with('[')
        && !host
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'.'))
    {
        return Err(WebUrlRejection::Malformed);
    }
    if !authority.starts_with('[') && !host_labels_ok(host) {
        return Err(WebUrlRejection::Malformed);
    }
    if let Some(port) = port {
        let digits =
            !port.is_empty() && port.len() <= 5 && port.bytes().all(|b| b.is_ascii_digit());
        if !digits || port.parse::<u32>().map_or(true, |n| n > 65_535) {
            return Err(WebUrlRejection::Malformed);
        }
    }
    Ok(())
}
