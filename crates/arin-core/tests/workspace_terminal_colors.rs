//! `Workspace` のターミナルの配色の口(T56b、ADR-027 の 2)。選び方(保存する)と実際の外観(保存しない)から、
//! ターミナルに使う外観を写しに載せることを見る。

use std::path::PathBuf;

use arin_core::layout::font_sizes::FontSizeTarget;
use arin_core::layout::theme::{Appearance, TerminalColorScheme};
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
fn 既定はテーマに合わせるで_外観を読むまではダーク() {
    let ws = restore(PersistedState::default());
    let snapshot = ws.snapshot();
    assert_eq!(
        snapshot.terminal_color_scheme,
        TerminalColorScheme::FollowTheme
    );
    assert_eq!(snapshot.terminal_appearance, Appearance::Dark);
    assert_eq!(
        ws.persisted_state().layout.terminal_color_scheme,
        TerminalColorScheme::FollowTheme
    );
}

#[test]
fn テーマに合わせるなら外観がライトのときターミナルもライト() {
    let mut ws = restore(PersistedState::default());
    assert!(ws.set_appearance(Appearance::Light));
    assert_eq!(ws.snapshot().terminal_appearance, Appearance::Light);
    assert!(
        !ws.set_appearance(Appearance::Light),
        "同じ外観は変わらない"
    );
    assert!(ws.set_appearance(Appearance::Dark));
    assert_eq!(ws.snapshot().terminal_appearance, Appearance::Dark);
}

#[test]
fn いつもダークなら外観がライトでもダーク() {
    let mut ws = restore(PersistedState::default());
    ws.set_appearance(Appearance::Light);
    assert!(ws.set_terminal_color_scheme(TerminalColorScheme::AlwaysDark));
    let snapshot = ws.snapshot();
    assert_eq!(
        snapshot.terminal_color_scheme,
        TerminalColorScheme::AlwaysDark
    );
    assert_eq!(snapshot.terminal_appearance, Appearance::Dark);
    assert_eq!(
        ws.persisted_state().layout.terminal_color_scheme,
        TerminalColorScheme::AlwaysDark
    );
    assert!(!ws.set_terminal_color_scheme(TerminalColorScheme::AlwaysDark));
    // いつもダークのあいだに外観が替わっても、ターミナルに使う外観は替わらない(写しは送らなくてよい)
    assert!(!ws.set_appearance(Appearance::Dark));
}

#[test]
fn 保存値の配色を起動時に持ち直し_既定に戻すでは変えない() {
    let mut state = PersistedState::default();
    state.layout.terminal_color_scheme = TerminalColorScheme::AlwaysDark;
    let mut ws = restore(state);
    assert_eq!(
        ws.snapshot().terminal_color_scheme,
        TerminalColorScheme::AlwaysDark
    );
    ws.step_font_size(FontSizeTarget::Terminal, 2);
    assert!(ws.reset_appearance());
    assert_eq!(
        ws.snapshot().terminal_color_scheme,
        TerminalColorScheme::AlwaysDark
    );
}

#[test]
fn 写しの値は_kebab_と小文字の文字列になる() {
    let mut ws = restore(PersistedState::default());
    ws.set_appearance(Appearance::Light);
    let value = serde_json::to_value(ws.snapshot()).unwrap();
    assert_eq!(
        value["terminalColorScheme"],
        serde_json::json!("follow-theme")
    );
    assert_eq!(value["terminalAppearance"], serde_json::json!("light"));
}

#[test]
fn 配色の選び方は外観から使う外観を決める() {
    use Appearance::{Dark, Light};
    use TerminalColorScheme::{AlwaysDark, FollowTheme};
    assert_eq!(FollowTheme.resolve(Light), Light);
    assert_eq!(FollowTheme.resolve(Dark), Dark);
    assert_eq!(AlwaysDark.resolve(Light), Dark);
    assert_eq!(AlwaysDark.resolve(Dark), Dark);
}
