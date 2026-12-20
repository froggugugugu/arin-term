//! テーマ(ライト・ダーク)の選び方(ADR-016)。
//!
//! 「システム(OS の設定に追従)・ライト・ダーク」の 3 つから選び、`state.json` の `ui.theme` に保存する
//! (読み書きは `persistence::codec`)。入出力はしない。選んだ値を macOS のアプリの外観に当てるのは `src-tauri`。

use serde::{Deserialize, Serialize};
use ts_rs::TS;

/// テーマの選び方(コマンド `set_theme` の引数。写しの `theme`)。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
pub enum ThemeMode {
    /// OS の設定に追従する。既定。
    #[default]
    System,
    /// いつもライト。
    Light,
    /// いつもダーク。
    Dark,
}

/// ターミナルの配色の選び方(設定画面の「ターミナルの配色」。`state.json` の `ui.terminalColorScheme`。T56b、ADR-027 の 2)。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "kebab-case")]
pub enum TerminalColorScheme {
    /// アプリの外観(ライト・ダーク)に合わせる。既定。
    #[default]
    FollowTheme,
    /// 外観によらず、いつも暗い地(M6 までの見た目)。
    AlwaysDark,
}

/// 実際の外観(ライトかダークか)。アプリの外観(テーマとシステムの設定から macOS が決めたもの)と、ターミナルの配色に使う。
/// 保存しない(`src-tauri` がウィンドウの外観を読んで当てる)。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
pub enum Appearance {
    /// ライト。
    Light,
    /// ダーク。外観をまだ読んでいないときの値(M6 までのターミナルの見た目と同じ)。
    #[default]
    Dark,
}

impl TerminalColorScheme {
    /// アプリの外観 `appearance` のときにターミナルに使う外観。
    #[must_use]
    pub const fn resolve(self, appearance: Appearance) -> Appearance {
        match self {
            Self::FollowTheme => appearance,
            Self::AlwaysDark => Appearance::Dark,
        }
    }
}
