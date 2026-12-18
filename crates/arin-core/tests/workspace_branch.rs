//! カードのブランチ名(`Workspace::apply_branches`、写しの `branch`)。FR-011、計画書 T57e。
//!
//! 規則: 見回りが読んだ結果(git でなければ `None`)を当てる。変わったときだけ `true`(写しを送るかどうか)。保存しない。

use std::path::PathBuf;

use arin_core::persistence::codec::PersistedState;
use arin_core::project::{Project, ProjectColor, ProjectId, RootReference};
use arin_core::workspace::{RootResolution, Startup, Workspace};

const HOME: &str = "/Users/me";

fn pid(n: u8) -> ProjectId {
    ProjectId::from_random_bytes([n; 16])
}

fn workspace() -> Workspace {
    let roots: Vec<(ProjectId, RootReference)> = (1..=2)
        .map(|n| {
            (
                pid(n),
                RootReference::new(PathBuf::from(format!("/Users/me/dev/p{n}")), None),
            )
        })
        .collect();
    Workspace::restore(
        "1.2.3",
        PathBuf::from(HOME),
        [("HOME", HOME)],
        Startup {
            state: PersistedState {
                projects: roots
                    .iter()
                    .map(|(id, root)| {
                        Project::restore(id.clone(), root.clone(), None, ProjectColor::Green)
                    })
                    .collect(),
                selected_project_id: Some(pid(1)),
                ..PersistedState::default()
            },
            roots: roots
                .into_iter()
                .map(|(id, root)| (id, RootResolution::Found(root)))
                .collect(),
            notice: None,
        },
    )
}

fn branches(ws: &Workspace) -> Vec<Option<String>> {
    ws.snapshot()
        .projects
        .into_iter()
        .map(|p| p.branch)
        .collect()
}

#[test]
fn 初めはブランチ名が無い() {
    assert_eq!(branches(&workspace()), vec![None, None]);
}

#[test]
fn 読んだブランチ名が写しに載り_変わらなければ偽() {
    let mut ws = workspace();

    assert!(ws.apply_branches(&[(pid(1), Some("main".to_owned())), (pid(2), None)]));
    assert_eq!(branches(&ws), vec![Some("main".to_owned()), None]);

    assert!(!ws.apply_branches(&[(pid(1), Some("main".to_owned())), (pid(2), None)]));

    assert!(ws.apply_branches(&[(pid(1), Some("feat/x".to_owned()))]));
    assert_eq!(branches(&ws), vec![Some("feat/x".to_owned()), None]);

    assert!(ws.apply_branches(&[(pid(1), None)]), "git でなくなった");
    assert_eq!(branches(&ws), vec![None, None]);
}

#[test]
fn 無いプロジェクトは無視する() {
    let mut ws = workspace();
    assert!(!ws.apply_branches(&[(pid(9), Some("main".to_owned()))]));
    assert_eq!(branches(&ws), vec![None, None]);
}

#[test]
fn ブランチ名は保存しない() {
    let mut ws = workspace();
    let before = ws.persisted_state();
    assert!(ws.apply_branches(&[(pid(1), Some("main".to_owned()))]));
    assert_eq!(ws.persisted_state(), before);
}
