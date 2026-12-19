//! アテンションの macOS 通知の判断(`Workspace::note_attention_event`)と設定(`set_notifications`・写しの
//! `notifications`)。FR-045 の 3 項目め、計画書 T57f、ADR-026。

use std::path::PathBuf;

use arin_core::notification::MIN_INTERVAL_MS;
use arin_core::persistence::codec::PersistedState;
use arin_core::project::{Project, ProjectColor, ProjectId, RootReference};
use arin_core::terminal::TerminalId;
use arin_core::workspace::{RootResolution, Startup, Workspace};

const HOME: &str = "/Users/me";

fn pid(n: u8) -> ProjectId {
    ProjectId::from_random_bytes([n; 16])
}

fn root(n: u8) -> RootReference {
    RootReference::new(PathBuf::from(format!("/Users/me/dev/p{n}")), None)
}

/// プロジェクト 1・2(どちらもタブ 2 枚。表示中は 1 枚目)。プロジェクト 1 を選び、通知は `enabled`。
fn workspace(enabled: bool) -> Workspace {
    let projects: Vec<(ProjectId, RootReference)> = (1..=2).map(|n| (pid(n), root(n))).collect();
    let mut state = PersistedState {
        projects: projects
            .iter()
            .map(|(id, root)| Project::restore(id.clone(), root.clone(), None, ProjectColor::Green))
            .collect(),
        selected_project_id: Some(pid(1)),
        ..PersistedState::default()
    };
    state.layout.notifications = enabled;
    let mut ws = Workspace::restore(
        "1.2.3",
        PathBuf::from(HOME),
        [("HOME", HOME)],
        Startup {
            state,
            roots: projects
                .iter()
                .map(|(id, root)| (id.clone(), RootResolution::Found(root.clone())))
                .collect(),
            notice: None,
        },
    );
    for n in 1..=2 {
        ws.open_terminal(&pid(n)).unwrap();
        let first = tabs_of(&ws, &pid(n))[0].clone();
        ws.activate_terminal(&first).unwrap();
    }
    ws.select_project(&pid(1)).unwrap();
    ws
}

fn tabs_of(ws: &Workspace, project: &ProjectId) -> Vec<TerminalId> {
    ws.snapshot()
        .projects
        .into_iter()
        .find(|p| &p.id == project)
        .map(|p| p.terminal_ids)
        .unwrap_or_default()
}

fn tid(n: u32) -> TerminalId {
    TerminalId::new(format!("terminal-{n}"))
}

#[test]
fn 設定は既定で偽_切り替えると変わったときだけ真を返し写しに載る() {
    let mut ws = workspace(false);
    assert!(!ws.notifications());
    assert!(!ws.snapshot().notifications);

    assert!(ws.set_notifications(true));
    assert!(!ws.set_notifications(true), "同じ値は変わらない");
    assert!(ws.snapshot().notifications);
    assert!(ws.persisted_state().layout.notifications);
}

#[test]
fn 許可が無いと分かったら_off_に戻して理由を写しに載せ_切り替えで理由を消す() {
    let mut ws = workspace(true);
    assert_eq!(ws.snapshot().notifications_notice, None);

    assert!(ws.turn_off_notifications("許可されていません".to_owned()));
    assert!(!ws.notifications());
    assert!(!ws.persisted_state().layout.notifications, "OFF を保存する");
    let snapshot = ws.snapshot();
    assert!(!snapshot.notifications);
    assert_eq!(
        snapshot.notifications_notice.as_deref(),
        Some("許可されていません")
    );
    assert!(
        !ws.turn_off_notifications("許可されていません".to_owned()),
        "同じなら変わらない"
    );

    // 本人が切り替えたら理由は消える(OFF のままでも)
    assert!(ws.set_notifications(false), "理由が消えるので変わった");
    assert_eq!(ws.snapshot().notifications_notice, None);
    assert!(ws.turn_off_notifications("許可されていません".to_owned()));
    assert!(ws.set_notifications(true));
    assert_eq!(ws.snapshot().notifications_notice, None);
}

#[test]
fn off_のときは印だけ立てて通知は出さない() {
    let mut ws = workspace(false);
    let hidden = tabs_of(&ws, &pid(1))[1].clone();

    let outcome = ws.note_attention_event(&hidden, false, 0);

    assert!(outcome.marked);
    assert_eq!(outcome.notification, None);
}

#[test]
fn 見ていないターミナルなら前面でも通知を出す_中身は表示名とタブ名() {
    let mut ws = workspace(true);
    let hidden = tabs_of(&ws, &pid(2))[1].clone();

    let outcome = ws.note_attention_event(&hidden, true, 0);

    assert!(outcome.marked);
    let content = outcome.notification.expect("通知を出す");
    assert_eq!(content.title, "p2");
    assert_eq!(content.body, "ターミナル 2");
    assert_eq!(content.key, format!("arin-attention-{hidden}"));
}

#[test]
fn 前面で見ているターミナルには出さず印も立てない() {
    let mut ws = workspace(true);
    let shown = ws.active_terminal().unwrap();

    let outcome = ws.note_attention_event(&shown, true, 0);

    assert!(!outcome.marked);
    assert_eq!(outcome.notification, None);
}

#[test]
fn 前面でなければ見ているターミナルでも出す_印は立てない() {
    let mut ws = workspace(true);
    let shown = ws.active_terminal().unwrap();

    let outcome = ws.note_attention_event(&shown, false, 0);

    assert!(!outcome.marked, "見ているので印は立てない(T57a のまま)");
    assert!(outcome.notification.is_some());
}

#[test]
fn 印が消えるまでは_2_回目を出さない_消えたあとは間隔を過ぎれば出す() {
    let mut ws = workspace(true);
    let hidden = tabs_of(&ws, &pid(1))[1].clone();

    assert!(
        ws.note_attention_event(&hidden, false, 0)
            .notification
            .is_some()
    );
    let again = ws.note_attention_event(&hidden, false, MIN_INTERVAL_MS * 10);
    assert!(!again.marked);
    assert_eq!(again.notification, None, "印が立っているあいだは出さない");

    // 見たら印が消える。別のタブへ移ってから、また契機
    ws.activate_terminal(&hidden).unwrap();
    let first = tabs_of(&ws, &pid(1))[0].clone();
    ws.activate_terminal(&first).unwrap();
    let after = ws.note_attention_event(&hidden, false, MIN_INTERVAL_MS * 10);
    assert!(after.marked);
    assert!(after.notification.is_some());
}

#[test]
fn 見ているターミナルの続く契機は間隔をあける() {
    let mut ws = workspace(true);
    let shown = ws.active_terminal().unwrap();

    assert!(
        ws.note_attention_event(&shown, false, 0)
            .notification
            .is_some()
    );
    assert_eq!(
        ws.note_attention_event(&shown, false, MIN_INTERVAL_MS - 1)
            .notification,
        None
    );
    assert!(
        ws.note_attention_event(&shown, false, MIN_INTERVAL_MS)
            .notification
            .is_some()
    );
}

#[test]
fn 手で付けた名前とプロセス名をタブ名に使う() {
    let mut ws = workspace(true);
    ws.rename_project(&pid(2), "仕事").unwrap();
    let [a, b] = [
        tabs_of(&ws, &pid(2))[0].clone(),
        tabs_of(&ws, &pid(2))[1].clone(),
    ];
    ws.apply_process_names(&[(a.clone(), Some("vim".to_owned()))]);
    ws.rename_terminal(&b, "ビルド").unwrap();

    let first = ws.note_attention_event(&a, true, 0).notification.unwrap();
    let second = ws.note_attention_event(&b, true, 0).notification.unwrap();

    assert_eq!((first.title.as_str(), first.body.as_str()), ("仕事", "vim"));
    assert_eq!(
        (second.title.as_str(), second.body.as_str()),
        ("仕事", "ビルド")
    );
}

#[test]
fn 無いターミナルの契機では何もしない() {
    let mut ws = workspace(true);
    let outcome = ws.note_attention_event(&tid(99), false, 0);
    assert!(!outcome.marked);
    assert_eq!(outcome.notification, None);
}
