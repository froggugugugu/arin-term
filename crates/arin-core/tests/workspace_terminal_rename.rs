//! タブ名を手で変える(`Workspace::rename_terminal`)。FR-046、計画書 T57d。
//!
//! 規則: 入力の前後の空白を除き、空なら自動の名前(「ターミナル N」)に戻す。制御文字と長すぎる名前は拒み、何も変えない。
//! 手で付けた名前は写しの `label` になり、`customLabel` が真になる(画面は前面のプロセス名より先に出す)。
//! 終了の確認の一覧(`RunningTerminal.label`)も同じ名前。保存しない(タブ自体を保存しない)。

use std::path::PathBuf;

use arin_core::persistence::codec::PersistedState;
use arin_core::project::{Project, ProjectColor, ProjectId, RootReference};
use arin_core::terminal::{MAX_TERMINAL_NAME_CHARS, TerminalError, TerminalId};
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

fn labels(ws: &Workspace) -> Vec<(String, bool)> {
    ws.snapshot()
        .terminals
        .into_iter()
        .map(|t| (t.label, t.custom_label))
        .collect()
}

#[test]
fn 名前を付けると写しのタブ名になり_空にすると自動に戻る() {
    let mut ws = workspace();

    ws.rename_terminal(&tid(2), "  ビルド  ").unwrap();
    assert_eq!(
        labels(&ws),
        vec![
            ("ターミナル 1".to_owned(), false),
            ("ビルド".to_owned(), true)
        ]
    );

    ws.rename_terminal(&tid(2), " \u{3000}").unwrap();
    assert_eq!(labels(&ws)[1], ("ターミナル 2".to_owned(), false));
}

#[test]
fn 終了の確認の一覧も同じ名前() {
    let mut ws = workspace();
    ws.rename_terminal(&tid(1), "サーバー").unwrap();
    let running = ws.running_terminals(&[tid(1), tid(2)]);
    let names: Vec<&str> = running.iter().map(|t| t.label.as_str()).collect();
    assert_eq!(names, vec!["サーバー", "ターミナル 2"]);
}

#[test]
fn 手で付けた名前は前面のプロセス名があっても写しの名前のまま() {
    let mut ws = workspace();
    ws.apply_process_names(&[(tid(1), Some("vim".to_owned()))]);
    ws.rename_terminal(&tid(1), "編集").unwrap();
    let tab = &ws.snapshot().terminals[0];
    assert_eq!(tab.label, "編集");
    assert!(tab.custom_label);
    // プロセス名は持ったまま(画面が手で付けた名前を先に出す)。
    assert_eq!(tab.process_name.as_deref(), Some("vim"));
}

#[test]
fn 制御文字と長すぎる名前は拒み何も変えない() {
    let mut ws = workspace();
    ws.rename_terminal(&tid(1), "元").unwrap();

    assert!(matches!(
        ws.rename_terminal(&tid(1), "a\nb"),
        Err(TerminalError::NameHasControl)
    ));
    for bad in [
        "a\u{2028}b",
        "a\u{202e}b",
        "a\u{200b}b",
        "a\u{2066}b",
        "a\u{feff}b",
    ] {
        assert!(
            matches!(
                ws.rename_terminal(&tid(1), bad),
                Err(TerminalError::NameHasControl)
            ),
            "{bad:?}"
        );
    }
    let long = "あ".repeat(MAX_TERMINAL_NAME_CHARS + 1);
    assert!(matches!(
        ws.rename_terminal(&tid(1), &long),
        Err(TerminalError::NameTooLong {
            max: MAX_TERMINAL_NAME_CHARS
        })
    ));
    assert_eq!(labels(&ws)[0], ("元".to_owned(), true));

    // 上限ちょうどは使える。
    let just = "あ".repeat(MAX_TERMINAL_NAME_CHARS);
    ws.rename_terminal(&tid(1), &just).unwrap();
    assert_eq!(labels(&ws)[0].0, just);
}

#[test]
fn 無いタブは見つからない() {
    let mut ws = workspace();
    assert!(matches!(
        ws.rename_terminal(&tid(9), "x"),
        Err(TerminalError::NotFound(_))
    ));
}

#[test]
fn 名前は保存する内容に入らない() {
    let mut ws = workspace();
    let before = ws.persisted_state();
    ws.rename_terminal(&tid(1), "x").unwrap();
    assert_eq!(ws.persisted_state(), before);
}
