//! `Workspace` のフォントの種類の口(T56a、ADR-027 の 3)。検査を通った名前だけを持ち、写しと保存する内容に載せる。

use std::path::PathBuf;

use arin_core::layout::font_family::FontFamilyError;
use arin_core::persistence::codec::PersistedState;
use arin_core::workspace::{Startup, Workspace};

const HOME: &str = "/Users/me";

fn restore(state: PersistedState) -> Workspace {
    Workspace::restore(
        "1.2.3",
        PathBuf::from(HOME),
        [("HOME", HOME)],
        Startup {
            state,
            roots: Vec::new(),
            notice: None,
        },
    )
}

#[test]
fn 既定は無しで写しは_null() {
    let ws = restore(PersistedState::default());
    assert_eq!(ws.snapshot().terminal_font_family, None);
    let value = serde_json::to_value(ws.snapshot()).unwrap();
    assert_eq!(value["terminalFontFamily"], serde_json::json!(null));
}

#[test]
fn 名前を替えると写しと保存する内容に載り_同じ名前と空は変わり方で真偽を返す() {
    let mut ws = restore(PersistedState::default());
    assert_eq!(ws.set_terminal_font_family(" Menlo "), Ok(true));
    assert_eq!(ws.snapshot().terminal_font_family.as_deref(), Some("Menlo"));
    assert_eq!(
        ws.persisted_state().layout.terminal_font_family.as_deref(),
        Some("Menlo")
    );
    assert_eq!(ws.set_terminal_font_family("Menlo"), Ok(false));
    assert_eq!(ws.set_terminal_font_family(""), Ok(true), "空にすると既定");
    assert_eq!(ws.snapshot().terminal_font_family, None);
    assert_eq!(ws.set_terminal_font_family("  "), Ok(false));
}

#[test]
fn 検査を通らない名前は何も変えずに理由を返す() {
    let mut ws = restore(PersistedState::default());
    ws.set_terminal_font_family("Menlo").unwrap();
    let before = ws.snapshot();
    assert_eq!(
        ws.set_terminal_font_family("Menlo; x"),
        Err(FontFamilyError::Forbidden)
    );
    assert!(matches!(
        ws.set_terminal_font_family(&"a".repeat(101)),
        Err(FontFamilyError::TooLong { .. })
    ));
    assert_eq!(ws.snapshot(), before);
}

#[test]
fn 保存値を起動時に持ち直し_既定に戻すで既定になる() {
    let mut state = PersistedState::default();
    state.layout.terminal_font_family = Some("SF Mono".to_owned());
    let mut ws = restore(state);
    assert_eq!(
        ws.snapshot().terminal_font_family.as_deref(),
        Some("SF Mono")
    );

    assert!(ws.reset_appearance(), "フォントだけが既定と違っても戻す");
    assert_eq!(ws.snapshot().terminal_font_family, None);
    assert!(!ws.reset_appearance());
}
