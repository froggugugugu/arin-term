//! Finder で表示・既定のアプリで開く(`NSWorkspace`。objc2-app-kit)。FR-018、設計書 §5.4。
//!
//! OS に頼む前に、パスが絶対パスであることと、対象があることをこちらで確かめる(無いパスを OS に渡さない)。
//! 確かめる処理([`check_revealable`]・[`check_openable`])と、OS に頼む処理(`request_*`)を分け、
//! 自動テストは前者だけを通す(Finder やアプリを開かない)。
//!
//! スレッド: どのスレッドからでも呼べる。`NSWorkspace` は AppKit の中でメインスレッド専用の印が付いていない型で、
//! objc2-app-kit 0.3.2 も `MainThreadMarker` を求めない。中で autoreleasepool を張る。
//! `openURL:` は起動の受け付けまで少し待つことがあるので、呼び出し側(`src-tauri`)はメインスレッドの外から呼ぶのがよい【仮定】。

use std::path::{Path, PathBuf};

use arin_core::ports::desktop::{AppCandidate, DesktopError, DesktopPort};
use objc2::rc::{Retained, autoreleasepool};
use objc2_app_kit::{NSWorkspace, NSWorkspaceOpenConfiguration};
use objc2_foundation::{NSArray, NSFileManager, NSString, NSURL};

/// `NSWorkspace` による [`DesktopPort`] の実装。状態を持たない。
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct MacDesktop;

impl MacDesktop {
    /// 作る。
    #[must_use]
    pub fn new() -> Self {
        Self
    }
}

impl DesktopPort for MacDesktop {
    fn reveal_in_finder(&self, path: &Path) -> Result<(), DesktopError> {
        check_revealable(path)?;
        request_reveal(path)
    }

    fn open_with_default_app(&self, path: &Path) -> Result<(), DesktopError> {
        check_openable(path)?;
        request_open(path)
    }

    fn open_release_page(&self, url: &str) -> Result<(), DesktopError> {
        if !arin_core::update::is_release_page(url) {
            return Err(DesktopError::Failed(format!(
                "開いてよいページではない: {url}"
            )));
        }
        request_open_url(url)
    }

    fn open_web_url(&self, url: &str) -> Result<(), DesktopError> {
        // 呼び出し側(src-tauri)も確かめるが、口の側でも必ず確かめる(ほかの経路から呼ばれても開かない)
        arin_core::web_url::check_web_url(url)
            .map_err(|reason| DesktopError::Failed(reason.message().to_owned()))?;
        request_open_url(url)
    }

    fn applications_for(&self, path: &Path) -> Result<Vec<AppCandidate>, DesktopError> {
        check_openable(path)?;
        request_applications(path)
    }

    fn open_with_application(&self, path: &Path, app: &Path) -> Result<(), DesktopError> {
        check_openable(path)?;
        check_application(app)?;
        request_open_with(path, app)
    }
}

/// 検査を通した URL を既定のブラウザ(`http`・`https` の既定のアプリ)で開かせる。シェルもプロセスも使わない。
fn request_open_url(url: &str) -> Result<(), DesktopError> {
    autoreleasepool(|_| {
        let ns_url = NSURL::URLWithString(&NSString::from_str(url))
            .ok_or_else(|| DesktopError::Failed("URL を作れなかった".to_owned()))?;
        if NSWorkspace::sharedWorkspace().openURL(&ns_url) {
            Ok(())
        } else {
            Err(DesktopError::Failed("ブラウザで開けなかった".to_owned()))
        }
    })
}

/// Finder で表示する前の検査。絶対パスで、項目そのものがあること(リンクはたどらない。
/// 先が無いシンボリックリンクも、リンク自体を選んで表示できる)。
///
/// # Errors
///
/// 絶対パスでないとき(`DesktopError::Failed`)、項目が無いとき(`DesktopError::NotFound`)。
pub fn check_revealable(path: &Path) -> Result<(), DesktopError> {
    require_absolute(path)?;
    match std::fs::symlink_metadata(path) {
        Ok(_) => Ok(()),
        Err(e) => Err(missing_or_failed(path, &e)),
    }
}

/// 既定のアプリで開く前の検査。絶対パスで、リンクをたどった先があること。
///
/// # Errors
///
/// 絶対パスでないとき(`DesktopError::Failed`)、先が無いとき(`DesktopError::NotFound`)。
pub fn check_openable(path: &Path) -> Result<(), DesktopError> {
    require_absolute(path)?;
    match std::fs::metadata(path) {
        Ok(_) => Ok(()),
        Err(e) => Err(missing_or_failed(path, &e)),
    }
}

fn require_absolute(path: &Path) -> Result<(), DesktopError> {
    if path.is_absolute() {
        Ok(())
    } else {
        Err(DesktopError::Failed(format!(
            "絶対パスではない: {}",
            path.display()
        )))
    }
}

fn missing_or_failed(path: &Path, e: &std::io::Error) -> DesktopError {
    if e.kind() == std::io::ErrorKind::NotFound {
        DesktopError::NotFound(path.display().to_string())
    } else {
        DesktopError::Failed(format!("{}: {e}", path.display()))
    }
}

/// パスをファイルの URL にする。UTF-8 でないパス(APFS では作れない。計画書 M3 の【仮定】24)は扱わない。
fn file_url(path: &Path) -> Result<Retained<NSURL>, DesktopError> {
    let text = path
        .to_str()
        .ok_or_else(|| DesktopError::Failed(format!("UTF-8 でないパス: {}", path.display())))?;
    file_url_from_str(text, path.is_dir())
        .ok_or_else(|| DesktopError::Failed(format!("URL にできないパス: {}", path.display())))
}

/// 絶対パスの文字列から、文字をそのまま保ったファイルの URL を作る(ペーストボードの書き込みと、
/// ゴミ箱=`fs/trash.rs` でも使う)。
///
/// `NSURL::fileURLWithPath` は名前を分解した形(NFD。`ダ` → `タ` + 濁点)に変えるので使わない。
/// 変えられた名前がペーストボードに載ると、貼り付け先で別の名前のファイルができてしまう(git では別のファイル)。
/// ここではバイト列を百分率符号化して `URLWithString` で作る。`dir` が真なら Finder と同じく末尾に `/` を付ける。
pub(crate) fn file_url_from_str(path: &str, dir: bool) -> Option<Retained<NSURL>> {
    if !path.starts_with('/') {
        return None;
    }
    let mut url = String::with_capacity(path.len() * 3 + 8);
    url.push_str("file://");
    for b in path.bytes() {
        if b.is_ascii_alphanumeric() || matches!(b, b'/' | b'-' | b'.' | b'_' | b'~') {
            url.push(char::from(b));
        } else {
            url.push_str(&format!("%{b:02X}"));
        }
    }
    if dir && !url.ends_with('/') {
        url.push('/');
    }
    NSURL::URLWithString(&NSString::from_str(&url))
}

/// アプリで開く前の、アプリの検査。絶対パスで、名前が `.app` で終わり、フォルダ(バンドル)としてあること。
///
/// # Errors
///
/// どれかに当たらないとき(`DesktopError::Failed`)、無いとき(`DesktopError::NotFound`)。
pub fn check_application(app: &Path) -> Result<(), DesktopError> {
    require_absolute(app)?;
    if app.extension().and_then(|e| e.to_str()) != Some("app") {
        return Err(DesktopError::Failed(format!(
            "アプリではない: {}",
            app.display()
        )));
    }
    match std::fs::metadata(app) {
        Ok(meta) if meta.is_dir() => Ok(()),
        Ok(_) => Err(DesktopError::Failed(format!(
            "アプリではない: {}",
            app.display()
        ))),
        Err(e) => Err(missing_or_failed(app, &e)),
    }
}

/// ファイルを開けるアプリの一覧を `NSWorkspace` に問い合わせる(`URLsForApplicationsToOpenURL:`。macOS 12 以降)。
/// 既定のアプリ(`URLForApplicationToOpenURL:`)に印を付け、表示名は `NSFileManager` の `displayNameAtPath:`(Finder と同じ名前)。
fn request_applications(path: &Path) -> Result<Vec<AppCandidate>, DesktopError> {
    autoreleasepool(|_| {
        let url = file_url(path)?;
        let workspace = NSWorkspace::sharedWorkspace();
        let default = workspace
            .URLForApplicationToOpenURL(&url)
            .and_then(|app| app.path())
            .map(|p| p.to_string());
        let files = NSFileManager::defaultManager();
        let mut found = Vec::new();
        for app in workspace.URLsForApplicationsToOpenURL(&url).to_vec() {
            let Some(app_path) = app.path().map(|p| p.to_string()) else {
                continue;
            };
            let name = files
                .displayNameAtPath(&NSString::from_str(&app_path))
                .to_string();
            found.push(AppCandidate {
                is_default: default.as_deref() == Some(app_path.as_str()),
                app: PathBuf::from(app_path),
                name,
            });
        }
        Ok(found)
    })
}

/// ファイルをアプリで開かせる(`openURLs:withApplicationAtURL:configuration:completionHandler:`。実際にアプリが起動する)。
/// 受け付けの結果は待たない(完了の通知は受けない)。シェルもプロセスも使わない。
fn request_open_with(path: &Path, app: &Path) -> Result<(), DesktopError> {
    autoreleasepool(|_| {
        let url = file_url(path)?;
        let app_text = app
            .to_str()
            .ok_or_else(|| DesktopError::Failed(format!("UTF-8 でないパス: {}", app.display())))?;
        let app_url = file_url_from_str(app_text, true).ok_or_else(|| {
            DesktopError::Failed(format!("URL にできないパス: {}", app.display()))
        })?;
        let urls = NSArray::from_retained_slice(&[url]);
        let configuration = NSWorkspaceOpenConfiguration::configuration();
        NSWorkspace::sharedWorkspace()
            .openURLs_withApplicationAtURL_configuration_completionHandler(
                &urls,
                &app_url,
                &configuration,
                None,
            );
        Ok(())
    })
}

/// Finder に、項目を選んだ状態で表示させる(実際に Finder が前に出る)。
fn request_reveal(path: &Path) -> Result<(), DesktopError> {
    autoreleasepool(|_| {
        let url = file_url(path)?;
        let urls = NSArray::from_retained_slice(&[url]);
        // 戻り値が無く、失敗を知る手段が無い(Finder が受け付けなくても黙る)
        NSWorkspace::sharedWorkspace().activateFileViewerSelectingURLs(&urls);
        Ok(())
    })
}

/// 既定のアプリで開かせる(実際にアプリが起動する)。
fn request_open(path: &Path) -> Result<(), DesktopError> {
    autoreleasepool(|_| {
        let url = file_url(path)?;
        if NSWorkspace::sharedWorkspace().openURL(&url) {
            Ok(())
        } else {
            Err(DesktopError::Failed(format!(
                "既定のアプリで開けなかった: {}",
                path.display()
            )))
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ファイルの_url_は空白と日本語を含むパスをそのまま表す() {
        let path = Path::new("/Users/someone/日本語 フォルダ/a b#c?.ts");
        autoreleasepool(|_| {
            let url = file_url(path).unwrap();
            assert!(url.isFileURL());
            assert_eq!(url.path().map(|p| p.to_string()).as_deref(), path.to_str());
        });
    }

    #[test]
    fn ファイルの_url_は名前を分解した形に変えない() {
        // `ダ` は 1 文字(NFC)のまま。fileURLWithPath は `タ` と濁点の 2 文字(NFD)に変える
        let path = "/tmp/フォルダ";
        autoreleasepool(|_| {
            let url = file_url_from_str(path, false).unwrap();
            assert_eq!(url.path().map(|p| p.to_string()).as_deref(), Some(path));
        });
    }

    #[test]
    fn フォルダの_url_は末尾にスラッシュを付けパスには付けない() {
        autoreleasepool(|_| {
            let url = file_url_from_str("/tmp/a b", true).unwrap();
            assert_eq!(
                url.absoluteString().map(|s| s.to_string()).as_deref(),
                Some("file:///tmp/a%20b/")
            );
            assert_eq!(
                url.path().map(|p| p.to_string()).as_deref(),
                Some("/tmp/a b")
            );
        });
    }

    #[test]
    fn 検査を通らない_url_はブラウザに渡さない() {
        // 検査で止まるので OS には渡らない(ブラウザは開かない)
        for bad in [
            "file:///etc/passwd",
            "javascript:alert(1)",
            "https://user:pass@example.com/",
            "https://example.com/a b",
        ] {
            assert!(
                matches!(
                    MacDesktop::new().open_web_url(bad),
                    Err(DesktopError::Failed(_))
                ),
                "{bad}"
            );
        }
    }

    #[test]
    fn アプリでないものではアプリとして開かない() {
        for bad in ["relative.app", "/tmp", "/bin/sh", "/nowhere/None.app"] {
            assert!(check_application(Path::new(bad)).is_err(), "{bad}");
        }
    }

    #[test]
    fn 開けるアプリの一覧を問い合わせられる() {
        // 本物の NSWorkspace に問い合わせる(読むだけ。アプリは開かない)。テキストのファイルには何か 1 つはある。
        let dir = std::env::temp_dir().join(format!("arin-open-with-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let file = std::fs::canonicalize(&dir).unwrap().join("a.txt");
        std::fs::write(&file, "x").unwrap();
        let apps = MacDesktop::new().applications_for(&file).unwrap();
        std::fs::remove_file(&file).unwrap();
        std::fs::remove_dir(&dir).unwrap();
        assert!(!apps.is_empty());
        assert!(apps.iter().all(|a| a.app.is_absolute()));
        assert!(apps.iter().filter(|a| a.is_default).count() <= 1);
    }

    #[test]
    fn 相対パスはファイルの_url_にしない() {
        assert!(file_url_from_str("src/a.ts", false).is_none());
    }

    #[test]
    fn utf8_でないパスは_url_にしない() {
        use std::os::unix::ffi::OsStrExt;
        let path = Path::new(std::ffi::OsStr::from_bytes(b"/tmp/\xff"));
        assert!(matches!(file_url(path), Err(DesktopError::Failed(_))));
    }
}
