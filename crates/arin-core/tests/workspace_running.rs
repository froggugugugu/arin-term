//! 実行中の印(`Workspace::apply_running`、写しの `running`)。FR-012、計画書 T57b。
//!
//! 規則: 見回りが調べた前面の結果(シェル以外が前面なら真、シェルなら偽)だけを当てる。調べられなかったもの
//! (`Foreground::Unknown`・PTY のロックが取れない)は呼び出し側が渡さないので、印はそのまま。
//! 印は表示値で保存しない。タブを閉じると一緒に消える。変わったときだけ `true`(写しを送るかどうか)。

use std::path::PathBuf;

use arin_core::persistence::codec::PersistedState;
use arin_core::project::{Project, ProjectColor, ProjectId, RootReference};
use arin_core::terminal::TerminalId;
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

fn running(ws: &Workspace) -> Vec<TerminalId> {
    ws.snapshot()
        .terminals
        .into_iter()
        .filter(|t| t.running)
        .map(|t| t.id)
        .collect()
}

#[test]
fn 新しいタブは実行中でない() {
    let ws = workspace();
    assert!(running(&ws).is_empty());
}

#[test]
fn シェル以外が前面になると印が立ち_シェルに戻ると消える() {
    let mut ws = workspace();

    assert!(ws.apply_running(&[(tid(2), true)]), "変わったので真");
    assert_eq!(running(&ws), vec![tid(2)]);

    assert!(ws.apply_running(&[(tid(2), false)]));
    assert!(running(&ws).is_empty());
}

#[test]
fn 変わらない見回りは偽() {
    let mut ws = workspace();
    assert!(ws.apply_running(&[(tid(1), true), (tid(2), false)]));

    assert!(!ws.apply_running(&[(tid(1), true), (tid(2), false)]));
    assert!(!ws.apply_running(&[]), "何も調べられなかった");
}

#[test]
fn 渡されなかったタブの印はそのまま() {
    // 調べられなかった(Unknown・ロックが取れない)ものは呼び出し側が渡さない
    let mut ws = workspace();
    assert!(ws.apply_running(&[(tid(1), true)]));

    assert!(!ws.apply_running(&[(tid(2), false)]));
    assert_eq!(running(&ws), vec![tid(1)]);
}

#[test]
fn 無いタブの結果は無視する() {
    let mut ws = workspace();
    assert!(!ws.apply_running(&[(tid(99), true)]));
    assert!(running(&ws).is_empty());
}

#[test]
fn 印は保存しない() {
    let mut ws = workspace();
    let before = ws.persisted_state();
    assert!(ws.apply_running(&[(tid(1), true)]));

    assert_eq!(ws.persisted_state(), before);
}
