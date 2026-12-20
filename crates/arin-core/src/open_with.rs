//! 「このアプリケーションで開く」の候補の規則(FR-034、計画書 T59f)。
//!
//! OS が返したアプリの一覧(`AppCandidate`。バンドルの絶対パスを含む)から、画面に出す候補(表示名と不透明な番号だけ)を作る。
//! 画面は番号で選び、アプリ(`src-tauri`)は開く直前にその番号のアプリがいま問い合わせた一覧に本当にあるかを確かめ直す
//! (画面が任意のアプリのパスを指定できない)。
//!
//! 規則: 表示名に表示できない文字(`crate::text`)を含む・空のアプリは出さない。末尾の `.app` は外す。同じバンドルは 1 つにする。
//! 同じ表示名が複数あれば、見分けられるよう置き場所(バンドルのあるフォルダ。ホームは `~` に縮める)を
//! 「名前 — 置き場所」の形で添える(置き場所に表示できない文字があればそのアプリは出さない)。
//! 既定のアプリを先頭に、ほかは表示名の順(大文字・小文字を区別しない。同じなら元の順)。数は `MAX_OPEN_WITH_APPS` まで。
//!
//! 登録しているプロジェクトのルートの下にあるアプリのバンドルは候補にしない(clone したリポジトリに入っていた偽の
//! 「TextEdit.app」を選ばせない)。判定は `is_inside_projects` で、実パスにそろえるのはアプリ(`src-tauri`)。
//!
//! 置き場所はアプリのバンドルの場所で、利用者のプロジェクトのパスではない(ルートの下のアプリは上の規則で出さない)。
//! 画面へ渡すのは Rust が作った表示用の文字列だけで、画面から受け取ることも、操作に使うこともない。

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::ports::desktop::AppCandidate;

/// 候補の数の上限。
pub const MAX_OPEN_WITH_APPS: usize = 30;

/// 表示名の長さの上限(文字数。超えたら出さない)。
pub const MAX_APP_NAME_CHARS: usize = 100;

/// 画面に出す候補 1 つ。アプリのパスは載せない。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct OpenWithApp {
    /// 候補の番号(問い合わせのたびに新しく振る。選ぶときにこれを送る)。
    pub id: u32,
    /// 表示名(末尾の `.app` を外したもの)。
    pub name: String,
    /// そのファイルの既定のアプリか(画面は名前の後ろに「(既定)」を付ける)。
    pub is_default: bool,
}

/// 画面に出す候補と、その番号のアプリのバンドルの絶対パス(アプリが覚えておく)。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OpenWithEntry {
    pub choice: OpenWithApp,
    pub app: PathBuf,
}

/// アプリのバンドル `real_app`(実パス)が、登録しているプロジェクトのルート(実パス)のどれかの下にあるか
/// (あれば候補にしない)。名前の前方一致ではなく、パスの要素で比べる。
#[must_use]
pub fn is_inside_projects(real_app: &Path, real_roots: &[PathBuf]) -> bool {
    real_roots.iter().any(|root| real_app.starts_with(root))
}

/// 置き場所の区切り(表示名との間)。
const LOCATION_SEPARATOR: &str = " \u{2014} ";

/// OS の一覧から画面に出す候補を作る。番号は `first_id` から順に振る。`home` は置き場所を `~` に縮めるのに使う。
#[must_use]
pub fn build_choices(
    candidates: Vec<AppCandidate>,
    first_id: u32,
    home: Option<&Path>,
) -> Vec<OpenWithEntry> {
    let mut kept: Vec<(String, AppCandidate)> = Vec::new();
    for candidate in candidates {
        let Some(name) = display_name(&candidate.name) else {
            continue;
        };
        if let Some((_, existing)) = kept.iter_mut().find(|(_, c)| c.app == candidate.app) {
            existing.is_default |= candidate.is_default;
            continue;
        }
        kept.push((name, candidate));
    }
    // 同じ表示名が複数あるものに置き場所を添える(添えられないものは出さない)。
    let duplicated: Vec<bool> = kept
        .iter()
        .map(|(name, _)| kept.iter().filter(|(other, _)| other == name).count() > 1)
        .collect();
    let mut kept: Vec<(String, AppCandidate)> = kept
        .into_iter()
        .zip(duplicated)
        .filter_map(|((name, candidate), duplicated)| {
            if !duplicated {
                return Some((name, candidate));
            }
            let location = location_label(&candidate.app, home)?;
            Some((format!("{name}{LOCATION_SEPARATOR}{location}"), candidate))
        })
        .collect();
    // 安定な並べ替え(同じ名前は元の順のまま)。
    kept.sort_by(|(a_name, a), (b_name, b)| {
        b.is_default
            .cmp(&a.is_default)
            .then_with(|| a_name.to_lowercase().cmp(&b_name.to_lowercase()))
    });
    kept.into_iter()
        .take(MAX_OPEN_WITH_APPS)
        .zip(first_id..)
        .map(|((name, candidate), id)| OpenWithEntry {
            choice: OpenWithApp {
                id,
                name,
                is_default: candidate.is_default,
            },
            app: candidate.app,
        })
        .collect()
}

/// バンドルのあるフォルダの表示用の文字列(ホームの下は `~` から)。表示できない文字を含めば `None`。
fn location_label(app: &Path, home: Option<&Path>) -> Option<String> {
    let parent = app.parent()?;
    let text = match home.and_then(|home| parent.strip_prefix(home).ok()) {
        Some(rest) if rest.as_os_str().is_empty() => "~".to_owned(),
        Some(rest) => format!("~/{}", rest.to_str()?),
        None => parent.to_str()?.to_owned(),
    };
    (!text.is_empty() && crate::text::is_displayable(&text)).then_some(text)
}

/// 表示名を整える。出さないものは `None`。
fn display_name(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    let name = trimmed.strip_suffix(".app").unwrap_or(trimmed).trim();
    if name.is_empty()
        || !crate::text::is_displayable(name)
        || name.chars().count() > MAX_APP_NAME_CHARS
    {
        return None;
    }
    Some(name.to_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn app(path: &str, name: &str, is_default: bool) -> AppCandidate {
        AppCandidate {
            app: PathBuf::from(path),
            name: name.to_owned(),
            is_default,
        }
    }

    #[test]
    fn 既定を先頭に名前の順で並べ番号を振る() {
        let entries = build_choices(
            vec![
                app("/A/Xcode.app", "Xcode", false),
                app("/A/TextEdit.app", "TextEdit.app", true),
                app("/A/atom.app", "atom", false),
            ],
            10,
            None,
        );
        let names: Vec<(u32, &str, bool)> = entries
            .iter()
            .map(|e| (e.choice.id, e.choice.name.as_str(), e.choice.is_default))
            .collect();
        assert_eq!(
            names,
            vec![
                (10, "TextEdit", true),
                (11, "atom", false),
                (12, "Xcode", false)
            ]
        );
        assert_eq!(entries[0].app, PathBuf::from("/A/TextEdit.app"));
    }

    #[test]
    fn 表示できない名前と空の名前と同じバンドルは出さない() {
        let entries = build_choices(
            vec![
                app("/A/a.app", "a\nb", false),
                app("/A/b.app", "b\u{202e}", false),
                app("/A/c.app", " .app ", false),
                app("/A/d.app", "D", false),
                app("/A/d.app", "D", true),
            ],
            1,
            None,
        );
        assert_eq!(entries.len(), 1);
        assert_eq!(entries[0].choice.name, "D");
        assert!(entries[0].choice.is_default, "重なったものの既定の印は残す");
    }

    #[test]
    fn 数に上限を置く() {
        let many: Vec<AppCandidate> = (0..(MAX_OPEN_WITH_APPS + 5))
            .map(|i| app(&format!("/A/{i}.app"), &format!("App {i:03}"), false))
            .collect();
        assert_eq!(build_choices(many, 1, None).len(), MAX_OPEN_WITH_APPS);
    }

    #[test]
    fn 画面へ送る形にパスは載らない() {
        let entries = build_choices(
            vec![app("/Applications/Secret.app", "Secret", true)],
            3,
            None,
        );
        let json = serde_json::to_value(&entries[0].choice).unwrap();
        assert_eq!(
            json,
            serde_json::json!({ "id": 3, "name": "Secret", "isDefault": true })
        );
    }

    #[test]
    fn プロジェクトのルートの下のアプリは候補から外す() {
        let roots = vec![PathBuf::from("/Users/me/src/repo")];
        assert!(is_inside_projects(
            Path::new("/Users/me/src/repo/tools/TextEdit.app"),
            &roots
        ));
        assert!(is_inside_projects(Path::new("/Users/me/src/repo"), &roots));
        assert!(
            !is_inside_projects(Path::new("/Users/me/src/repo2/TextEdit.app"), &roots),
            "名前の前方一致ではなく要素で比べる"
        );
        assert!(!is_inside_projects(
            Path::new("/System/Applications/TextEdit.app"),
            &roots
        ));
        assert!(!is_inside_projects(Path::new("/Applications/X.app"), &[]));
    }

    #[test]
    fn 同じ表示名が複数あれば置き場所を添えホームは縮める() {
        let entries = build_choices(
            vec![
                app("/Applications/Xcode.app", "Xcode", false),
                app("/Users/me/Applications/Xcode.app", "Xcode.app", false),
                app("/Applications/TextEdit.app", "TextEdit", false),
            ],
            1,
            Some(Path::new("/Users/me")),
        );
        let names: Vec<&str> = entries.iter().map(|e| e.choice.name.as_str()).collect();
        assert_eq!(
            names,
            vec![
                "TextEdit",
                "Xcode \u{2014} /Applications",
                "Xcode \u{2014} ~/Applications"
            ]
        );
    }

    #[test]
    fn 置き場所が表示できない文字を含む同名のアプリは出さない() {
        let entries = build_choices(
            vec![
                app("/Applications/Xcode.app", "Xcode", false),
                app("/tmp/a\u{202e}b/Xcode.app", "Xcode", false),
            ],
            1,
            None,
        );
        let names: Vec<&str> = entries.iter().map(|e| e.choice.name.as_str()).collect();
        assert_eq!(names, vec!["Xcode \u{2014} /Applications"]);
    }
}
