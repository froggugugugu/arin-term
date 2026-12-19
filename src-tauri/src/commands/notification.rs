//! アテンションの macOS 通知の設定のコマンド(T57f、ADR-026)。中身は `crate::notifications`。

use tauri::{AppHandle, Runtime};

use crate::notifications;

/// 設定「通知」を切り替える(設定画面)。ON にするときは通知の許可を求め、取れたときだけ ON にする
/// (本人が答えるまで待つので、メインスレッドの外で待つ)。取れなければ OFF のまま、理由の文を返す。
/// 結果は写しの `notifications` で届く。
///
/// # Errors
///
/// 許可が取れなかったとき(設定画面に出す短い文)。
#[tauri::command]
pub async fn set_notifications<R: Runtime>(app: AppHandle<R>, enabled: bool) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || notifications::set_enabled(&app, enabled))
        .await
        .unwrap_or_else(|_| Err("通知の許可を確かめられませんでした".to_owned()))
}
