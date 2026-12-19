//! タブ名に出す前面のプロセス名(`Workspace::apply_process_names`、写しの `processName`)。FR-046、計画書 T57c。
//!
//! 規則: 見回りが調べた前面のプロセス名を当てる(シェルが前面なら `None`)。調べられなかったものは呼び出し側が渡さない
//! ので、名前はそのまま。名前は外から来る文字列なので、制御文字を除き、前後の空白を除き、長さの上限で切る。空なら `None`。
//! 表示値で保存しない。変わったときだけ `true`(写しを送るかどうか)。

use std::path::PathBuf;

use arin_core::persistence::codec::PersistedState;
use arin_core::project::{Project, ProjectColor, ProjectId, RootReference};
use arin_core::terminal::{MAX_PROCESS_NAME_CHARS, TerminalId, sanitize_process_name};
use arin_core::workspace::{RootResolution, Startup, Workspace};

const HOME: &str = "/Users/me";

fn pid(n: u8) -> ProjectId {
    ProjectId::from_random_bytes([n; 16])
}

/// プロジェクト 1 にタブ 2 枚(`terminal-1`・`terminal-2`)。
fn workspace() -> Workspace {
    let root = RootReference::new(PathBuf::from("/Users/me/dev/p1"), None);
    let mut ws = Workspace::restore(
        "1.2.3",
        PathBuf::from(HOME),
        [("HOME", HOME)],
        Startup {
            state: PersistedState {
                projects: vec![Project::restore(
                    pid(1),
                    root.clone(),
                    None,
                    ProjectColor::Green,
                )],
                selected_project_id: Some(pid(1)),
                ..PersistedState::default()
            },
            roots: vec![(pid(1), RootResolution::Found(root))],
            notice: None,
        },
    );
    ws.open_terminal(&pid(1)).unwrap();
    ws
}

fn tid(n: u32) -> TerminalId {
    TerminalId::new(format!("terminal-{n}"))
}

fn names(ws: &Workspace) -> Vec<(String, Option<String>)> {
    ws.snapshot()
        .terminals
        .into_iter()
        .map(|t| (t.label, t.process_name))
        .collect()
}

fn name(text: &str) -> Option<String> {
    Some(text.to_owned())
}

#[test]
fn 新しいタブはプロセス名を持たない() {
    let ws = workspace();
    assert_eq!(
        names(&ws),
        vec![
            ("ターミナル 1".to_owned(), None),
            ("ターミナル 2".to_owned(), None)
        ]
    );
}

#[test]
fn 前面のプロセス名が付き_シェルに戻ると消える() {
    let mut ws = workspace();

    assert!(ws.apply_process_names(&[(tid(2), name("vim"))]));
    assert_eq!(names(&ws)[1], ("ターミナル 2".to_owned(), name("vim")));
    // 表示名(「ターミナル N」)は変えない。
    assert_eq!(names(&ws)[0], ("ターミナル 1".to_owned(), None));

    assert!(ws.apply_process_names(&[(tid(2), None)]));
    assert_eq!(names(&ws)[1], ("ターミナル 2".to_owned(), None));
}

#[test]
fn 変わらない見回りは偽() {
    let mut ws = workspace();
    assert!(ws.apply_process_names(&[(tid(1), name("node")), (tid(2), None)]));
    assert!(!ws.apply_process_names(&[(tid(1), name("node")), (tid(2), None)]));
    // 渡さなかったタブはそのまま。
    assert!(!ws.apply_process_names(&[]));
    assert_eq!(names(&ws)[0].1, name("node"));
}

#[test]
fn 無い_id_は無視する() {
    let mut ws = workspace();
    assert!(!ws.apply_process_names(&[(tid(9), name("vim"))]));
}

#[test]
fn 名前の制御文字を除き_空なら無しにする() {
    let mut ws = workspace();
    assert!(ws.apply_process_names(&[(tid(1), name("\u{1b}[31mvi\u{7}m\n"))]));
    assert_eq!(names(&ws)[0].1, name("[31mvim"));

    assert!(ws.apply_process_names(&[(tid(1), name(" \t\u{0}"))]));
    assert_eq!(names(&ws)[0].1, None);
}

#[test]
fn 名前の整え方() {
    assert_eq!(sanitize_process_name("vim"), name("vim"));
    assert_eq!(sanitize_process_name("  node  "), name("node"));
    assert_eq!(sanitize_process_name("a\u{0}b\u{7f}c\u{9b}d"), name("abcd"));
    assert_eq!(sanitize_process_name(""), None);
    assert_eq!(sanitize_process_name("\n\r"), None);
    // 書字方向の制御と幅の無い文字も除く(ブランチ名と同じ判定。見た目の並びを変えさせない)。
    assert_eq!(
        sanitize_process_name("a\u{202e}b\u{200b}c\u{2066}d\u{feff}e\u{2028}f"),
        name("abcdef")
    );
    assert_eq!(sanitize_process_name("\u{202e}\u{200f}"), None);
    // HTML の形の文字はそのまま(画面は文字として出すだけ)。
    assert_eq!(sanitize_process_name("<b>x</b>"), name("<b>x</b>"));

    assert_eq!(MAX_PROCESS_NAME_CHARS, 64);
    let long = "あ".repeat(MAX_PROCESS_NAME_CHARS + 10);
    let cut = sanitize_process_name(&long).unwrap();
    assert_eq!(cut.chars().count(), MAX_PROCESS_NAME_CHARS);
}

#[test]
fn 閉じたタブの名前は残らない() {
    let mut ws = workspace();
    ws.apply_process_names(&[(tid(2), name("vim"))]);
    ws.close_terminal(&tid(2)).unwrap();
    assert_eq!(names(&ws), vec![("ターミナル 1".to_owned(), None)]);
}
