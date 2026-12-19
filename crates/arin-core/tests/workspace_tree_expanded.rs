//! ツリーの展開状態の保存値(`Workspace::tree_expanded`・`set_tree_expanded`)。FR-020、計画書 T59a。

use std::path::PathBuf;

use arin_core::paths::RelPath;
use arin_core::persistence::codec::PersistedState;
use arin_core::project::{
    MAX_SAVED_EXPANDED, Project, ProjectColor, ProjectError, ProjectId, RootReference,
};
use arin_core::workspace::{RootResolution, Startup, Workspace};

const HOME: &str = "/Users/me";

fn pid(n: u8) -> ProjectId {
    ProjectId::from_random_bytes([n; 16])
}

fn rel(text: &str) -> RelPath {
    RelPath::parse(text).unwrap()
}

fn workspace(saved: &[&str]) -> Workspace {
    let root = RootReference::new(PathBuf::from("/Users/me/dev/p1"), None);
    Workspace::restore(
        "1.2.3",
        PathBuf::from(HOME),
        [("HOME", HOME)],
        Startup {
            state: PersistedState {
                projects: vec![
                    Project::restore(pid(1), root.clone(), None, ProjectColor::Green)
                        .with_expanded(saved.iter().map(|p| rel(p))),
                ],
                selected_project_id: Some(pid(1)),
                ..PersistedState::default()
            },
            roots: vec![(pid(1), RootResolution::Found(root))],
            notice: None,
        },
    )
}

#[test]
fn 保存してある展開状態を浅い順で返す() {
    let ws = workspace(&["src/a", "src"]);
    assert_eq!(
        ws.tree_expanded(&pid(1)).unwrap(),
        vec![rel("src"), rel("src/a")]
    );
}

#[test]
fn 展開状態を置き換えると保存する内容が変わる() {
    let mut ws = workspace(&[]);

    assert!(
        ws.set_tree_expanded(&pid(1), vec![rel("src/a"), rel("src"), rel("src")])
            .unwrap()
    );
    assert_eq!(
        ws.tree_expanded(&pid(1)).unwrap(),
        vec![rel("src"), rel("src/a")]
    );
    assert_eq!(
        ws.persisted_state().projects[0].expanded(),
        &[rel("src"), rel("src/a")]
    );

    assert!(
        !ws.set_tree_expanded(&pid(1), vec![rel("src"), rel("src/a")])
            .unwrap(),
        "同じ"
    );
    assert!(ws.set_tree_expanded(&pid(1), vec![]).unwrap(), "全部閉じた");
    assert!(ws.persisted_state().projects[0].expanded().is_empty());
}

#[test]
fn ルートは保存せず_上限を超えた分は捨てる() {
    let mut ws = workspace(&[]);
    let many: Vec<RelPath> = (0..MAX_SAVED_EXPANDED + 10)
        .map(|n| rel(&format!("d{n:04}")))
        .chain([RelPath::root()])
        .collect();
    assert!(ws.set_tree_expanded(&pid(1), many).unwrap());
    let saved = ws.tree_expanded(&pid(1)).unwrap();
    assert_eq!(saved.len(), MAX_SAVED_EXPANDED);
    assert!(saved.iter().all(|p| !p.as_str().is_empty()));
}

#[test]
fn 無いプロジェクトは失敗() {
    let mut ws = workspace(&[]);
    assert_eq!(
        ws.set_tree_expanded(&pid(9), vec![rel("src")]),
        Err(ProjectError::NotFound(pid(9)))
    );
    assert_eq!(
        ws.tree_expanded(&pid(9)),
        Err(ProjectError::NotFound(pid(9)))
    );
}
