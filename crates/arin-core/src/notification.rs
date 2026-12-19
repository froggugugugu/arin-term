//! macOS 通知(FR-045 の 3 項目め。計画書 T57f、ADR-026)の純粋な判断。
//!
//! - 出すか: 設定が ON で、アテンションの契機(BEL・OSC 9・OSC 777。T57a の印と同じ契機)があり、
//!   「アプリが前面でない」か「そのターミナルを見ていない(`Workspace::attended_terminals` に無い)」とき([`should_notify`])
//! - 連打の抑え: 印が既に立っているあいだの契機では出さない(印が消えるまで 1 回)。加えて、同じターミナルは
//!   [`MIN_INTERVAL_MS`] のあいだ 2 回目を出さない([`NotificationThrottle`])
//! - 中身: 題はプロジェクトの表示名、本文はタブ名([`tab_title`]。画面の `tabTitle.ts` と同じ順)だけ。
//!   ターミナルの出力(OSC 9・777 の本文を含む)は載せない(秘密が通知センターやロック画面に出ないように)。
//!   どちらも表示できない文字(`crate::text`)を空白に替え、長さに上限を付ける([`display_text`])
//!
//! 実際に出す口は `crate::ports::notification::NotificationPort`(実装は `arin-platform/src/notification/`)。

use std::collections::HashMap;

use crate::terminal::{TerminalId, TerminalTab};
use crate::text::is_hidden_or_control;

/// 題(プロジェクトの表示名)の文字数の上限。超えたら末尾を「…」にする。
pub const TITLE_MAX_CHARS: usize = 64;

/// 本文(タブ名)の文字数の上限。超えたら末尾を「…」にする。
pub const BODY_MAX_CHARS: usize = 64;

/// 同じターミナルの通知の最短の間隔(ミリ秒)。
pub const MIN_INTERVAL_MS: u64 = 10_000;

/// 題が空になったときの題。
pub const FALLBACK_TITLE: &str = "Arin";

/// 本文が空になったときの本文。
pub const FALLBACK_BODY: &str = "ターミナル";

/// 通知の識別子の頭(同じターミナルの通知は同じ識別子で、通知センターでは新しいものに置き換わる)。
const KEY_PREFIX: &str = "arin-attention-";

/// 出す通知 1 つ。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NotificationContent {
    /// 通知の識別子(`arin-attention-<ターミナルの ID>`)。
    pub key: String,
    /// 題(プロジェクトの表示名)。
    pub title: String,
    /// 本文(タブ名)。
    pub body: String,
}

impl NotificationContent {
    /// 題と本文を整えて作る(表示できない文字を空白に替え、上限で切る。空なら既定の文字)。
    #[must_use]
    pub fn compose(terminal: &TerminalId, project_name: &str, tab_title: &str) -> Self {
        let title = display_text(project_name, TITLE_MAX_CHARS);
        let body = display_text(tab_title, BODY_MAX_CHARS);
        Self {
            key: format!("{KEY_PREFIX}{terminal}"),
            title: if title.is_empty() {
                FALLBACK_TITLE.to_owned()
            } else {
                title
            },
            body: if body.is_empty() {
                FALLBACK_BODY.to_owned()
            } else {
                body
            },
        }
    }
}

/// 通知に出せる 1 行の文字列にする。表示できない文字(制御文字・書字方向の制御・幅の無い文字。`crate::text`)は空白に替え、
/// 続く空白を 1 つにまとめて前後を落とす。`max_chars` 文字を超えたら `max_chars - 1` 文字に「…」を足す。
#[must_use]
pub fn display_text(text: &str, max_chars: usize) -> String {
    let mut words: Vec<&str> = Vec::new();
    for word in text.split(|c: char| c.is_whitespace() || is_hidden_or_control(c)) {
        if !word.is_empty() {
            words.push(word);
        }
    }
    let joined = words.join(" ");
    if joined.chars().count() <= max_chars {
        return joined;
    }
    let mut cut: String = joined.chars().take(max_chars.saturating_sub(1)).collect();
    cut.truncate(cut.trim_end().len());
    cut.push('…');
    cut
}

/// タブ名(画面の `src/logic/terminal/tabTitle.ts` と同じ順): 手で付けた名前 → 前面のプロセス名 →「ターミナル N」。
#[must_use]
pub fn tab_title(tab: &TerminalTab) -> &str {
    if let Some(custom) = tab.custom_label.as_deref() {
        return custom;
    }
    match tab.process_name.as_deref() {
        Some(name) if !name.is_empty() => name,
        _ => &tab.label,
    }
}

/// アテンションの契機があったときの様子。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct AttentionMoment {
    /// 設定「通知」が ON か。
    pub enabled: bool,
    /// アプリ(ウィンドウ)が前面か。
    pub app_active: bool,
    /// そのターミナルを見ているか(`Workspace::attended_terminals` にあるか)。
    pub attended: bool,
    /// 契機の前から印が立っていたか(立っていれば、印が消えるまで出さない)。
    pub already_marked: bool,
}

/// 間隔を考えずに、通知を出す場面か。
#[must_use]
pub const fn should_notify(moment: AttentionMoment) -> bool {
    moment.enabled && !moment.already_marked && (!moment.app_active || !moment.attended)
}

/// 同じターミナルの通知の間隔をあける(最後に出した時刻を持つ。時刻は呼び出し側の単調な時計のミリ秒)。
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct NotificationThrottle {
    last: HashMap<TerminalId, u64>,
}

impl NotificationThrottle {
    /// 作る。
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    /// いま出してよいか。よければ時刻を覚えて `true`。間隔を過ぎた記録はここで捨てる(閉じたターミナルの記録も残らない)。
    pub fn allow(&mut self, id: &TerminalId, now_ms: u64) -> bool {
        self.last
            .retain(|_, at| now_ms.saturating_sub(*at) < MIN_INTERVAL_MS && *at <= now_ms);
        if self.last.contains_key(id) {
            return false;
        }
        self.last.insert(id.clone(), now_ms);
        true
    }

    /// 覚えている記録の数(テスト用)。
    #[must_use]
    pub fn len(&self) -> usize {
        self.last.len()
    }

    /// 記録が無いか。
    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.last.is_empty()
    }
}

/// アテンションの契機の結果(`Workspace::note_attention_event`)。
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct AttentionOutcome {
    /// 印が立った(写しを送る)。
    pub marked: bool,
    /// 出す通知(出さないなら `None`)。
    pub notification: Option<NotificationContent>,
}
