//! macOS 通知の純粋な判断(`arin_core::notification`)。T57f、ADR-026。

use arin_core::notification::{
    AttentionMoment, BODY_MAX_CHARS, FALLBACK_BODY, FALLBACK_TITLE, MIN_INTERVAL_MS,
    NotificationContent, NotificationThrottle, TITLE_MAX_CHARS, display_text, should_notify,
};
use arin_core::terminal::TerminalId;

fn tid(n: u32) -> TerminalId {
    TerminalId::new(format!("terminal-{n}"))
}

const fn moment(enabled: bool, app_active: bool, attended: bool, already: bool) -> AttentionMoment {
    AttentionMoment {
        enabled,
        app_active,
        attended,
        already_marked: already,
    }
}

// ── 出すか ──

#[test]
fn 設定が_off_なら出さない() {
    for app_active in [true, false] {
        for attended in [true, false] {
            assert!(!should_notify(moment(false, app_active, attended, false)));
        }
    }
}

#[test]
fn 前面で見ているターミナルなら出さない() {
    assert!(!should_notify(moment(true, true, true, false)));
}

#[test]
fn 前面でないか見ていなければ出す() {
    assert!(
        should_notify(moment(true, false, true, false)),
        "前面でない"
    );
    assert!(
        should_notify(moment(true, true, false, false)),
        "見ていない"
    );
    assert!(should_notify(moment(true, false, false, false)), "両方");
}

#[test]
fn 印が既に立っていれば印が消えるまで出さない() {
    assert!(!should_notify(moment(true, false, false, true)));
    assert!(!should_notify(moment(true, true, false, true)));
}

// ── 間隔 ──

#[test]
fn 同じターミナルは間隔のあいだ_2_回目を出さない() {
    let mut throttle = NotificationThrottle::new();
    assert!(throttle.allow(&tid(1), 1_000));
    assert!(!throttle.allow(&tid(1), 1_000 + MIN_INTERVAL_MS - 1));
    assert!(throttle.allow(&tid(1), 1_000 + MIN_INTERVAL_MS));
}

#[test]
fn 別のターミナルは間隔に関係なく出す() {
    let mut throttle = NotificationThrottle::new();
    assert!(throttle.allow(&tid(1), 0));
    assert!(throttle.allow(&tid(2), 1));
    assert!(!throttle.allow(&tid(1), 2));
}

#[test]
fn 間隔を過ぎた記録は捨てる() {
    let mut throttle = NotificationThrottle::new();
    for n in 1..=5 {
        assert!(throttle.allow(&tid(n), u64::from(n)));
    }
    assert_eq!(throttle.len(), 5);
    assert!(throttle.allow(&tid(9), 100 + MIN_INTERVAL_MS));
    assert_eq!(throttle.len(), 1, "古い 5 件は捨て、新しい 1 件だけ");
}

#[test]
fn 時計が戻っても止まりきらない() {
    let mut throttle = NotificationThrottle::new();
    assert!(throttle.allow(&tid(1), 50_000));
    assert!(throttle.allow(&tid(1), 10), "未来の記録は捨てて出す");
}

// ── 中身 ──

#[test]
fn 題はプロジェクト名_本文はタブ名で_識別子はターミナルごと() {
    let content = NotificationContent::compose(&tid(3), "arin-term", "claude");
    assert_eq!(
        content,
        NotificationContent {
            key: "arin-attention-terminal-3".to_owned(),
            title: "arin-term".to_owned(),
            body: "claude".to_owned(),
        }
    );
}

#[test]
fn 表示できない文字は空白にして続く空白をまとめる() {
    assert_eq!(display_text("a\nb\u{1b}[31mc", 64), "a b [31mc");
    assert_eq!(display_text("  x\u{202e}\u{200b}y  ", 64), "x y");
    assert_eq!(display_text("日本語\tの\u{3000}名前", 64), "日本語 の 名前");
}

#[test]
fn 長い文字列は上限で切って末尾を三点にする() {
    let long = "あ".repeat(TITLE_MAX_CHARS + 10);
    let cut = display_text(&long, TITLE_MAX_CHARS);
    assert_eq!(cut.chars().count(), TITLE_MAX_CHARS);
    assert!(cut.ends_with('…'));

    let exact = "a".repeat(BODY_MAX_CHARS);
    assert_eq!(
        display_text(&exact, BODY_MAX_CHARS),
        exact,
        "ちょうどは切らない"
    );
}

#[test]
fn 空になったら既定の題と本文() {
    let content = NotificationContent::compose(&tid(1), "\u{7}\n", " \u{200d} ");
    assert_eq!(content.title, FALLBACK_TITLE);
    assert_eq!(content.body, FALLBACK_BODY);
}

#[test]
fn 題と本文に表示できない文字が残らない() {
    let nasty = "x\u{0}\u{7f}\u{85}\u{2028}\u{2066}\u{feff}y";
    let content = NotificationContent::compose(&tid(1), nasty, nasty);
    assert!(arin_core::text::is_displayable(&content.title));
    assert!(arin_core::text::is_displayable(&content.body));
}
