//! 「このアプリケーションで開く」の候補の規則(FR-034、計画書 T59f)。
//!
//! OS が返したアプリの一覧(`AppCandidate`。バンドルの絶対パスを含む)から、画面に出す候補(表示名と不透明な番号だけ)を作る。
//! 画面は番号で選び、アプリ(`src-tauri`)は開く直前にその番号のアプリがいま問い合わせた一覧に本当にあるかを確かめ直す
//! (画面が任意のアプリのパスを指定できない)。
//!
//! 規則: 表示名に表示できない文字(`crate::text`)を含む・空のアプリは出さない。末尾の `.app` は外す。同じバンドルは 1 つにする。
//! 既定のアプリを先頭に、ほかは表示名の順(大文字・小文字を区別しない。同じなら元の順)。数は `MAX_OPEN_WITH_APPS` まで。

use std::path::PathBuf;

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

/// OS の一覧から画面に出す候補を作る。番号は `first_id` から順に振る。
#[must_use]
pub fn build_choices(candidates: Vec<AppCandidate>, first_id: u32) -> Vec<OpenWithEntry> {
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
        assert_eq!(build_choices(many, 1).len(), MAX_OPEN_WITH_APPS);
    }

    #[test]
    fn 画面へ送る形にパスは載らない() {
        let entries = build_choices(vec![app("/Applications/Secret.app", "Secret", true)], 3);
        let json = serde_json::to_value(&entries[0].choice).unwrap();
        assert_eq!(
            json,
            serde_json::json!({ "id": 3, "name": "Secret", "isDefault": true })
        );
    }
}
