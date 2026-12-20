//! 起動直後の写しのターミナルの外観(T56b)が、テーマを当てる前のウィンドウの外観で決まらないことを確かめる。
//!
//! 本物のランタイムでは、テーマの適用(`ThemeApplier`)はイベントループで当たり、適用のあとに積んだ読み直しが
//! 正しい外観を届ける。setup の中で同期してウィンドウの外観を読むと、適用前の古い値(OS の外観)になり、
//! OS がライト・アプリがダークのとき起動直後にターミナルが一瞬ライトになる。
//!
//! 模擬ランタイムは外観の切替を実装していない(`set_theme` は panic する)ので、記録するだけの中身を setup の前に入れる。
//! 模擬のウィンドウの `theme()` はいつもライトを返す(= 適用前の古い OS の外観に見立てる)。
//! 模擬のアプリを 1 プロセスで何度も作らないため、テストのバイナリを分けている(`harness = false`)。

mod support;

use std::cell::Cell;
use std::fs;
use std::rc::Rc;
use std::sync::{Arc, Mutex};

use arin_core::layout::theme::{Appearance, ThemeMode};
use arin_lib::sessions::SessionRegistry;
use tauri::test::MockRuntime;
use tauri::{Manager, RunEvent};

fn main() {
    let state_dir = support::TempDir::new("startup-appearance");
    // アプリの外観はダーク(保存してあるテーマ)。
    fs::write(
        state_dir.path().join(support::STATE_FILE_NAME),
        r#"{ "schemaVersion": 1, "projects": [], "ui": { "theme": "dark" } }"#,
    )
    .expect("状態ファイルを置けなかった");
    let app = arin_lib::builder::<MockRuntime>(support::launch_in(&state_dir, false))
        .build(tauri::generate_context!())
        .unwrap_or_else(|e| panic!("組み立てに失敗した: {e}"));
    // setup より前に、当てる口へ記録するだけの中身を入れる(本物の `run` が `install_theme_applier` を入れるのと同じ順)。
    let applied: Arc<Mutex<Vec<ThemeMode>>> = Arc::default();
    let record = Arc::clone(&applied);
    app.state::<arin_lib::ThemeApplier>()
        .install(move |theme| record.lock().unwrap().push(theme));

    let done = Rc::new(Cell::new(false));
    let seen = Rc::clone(&done);
    app.run_return(move |handle, event| {
        if let RunEvent::Ready = event {
            let sessions = handle.state::<SessionRegistry>();
            assert_eq!(*applied.lock().unwrap(), vec![ThemeMode::Dark]);
            assert_eq!(
                sessions.snapshot().terminal_appearance,
                Appearance::Dark,
                "setup の中でテーマの適用前の外観(ライト)を読んだ"
            );
            // 適用のあとに積んだ読み直しが届く(本物では `run_on_main_thread` の後ろでウィンドウの外観を読む)。
            arin_lib::lifecycle::on_window_theme_changed(handle, tauri::Theme::Dark);
            assert_eq!(sessions.snapshot().terminal_appearance, Appearance::Dark);
            println!(
                "test 起動直後の写しのターミナルの外観はテーマの適用前の値で決まらない ... ok"
            );
            seen.set(true);
            for window in handle.webview_windows().into_values() {
                window.destroy().expect("ウィンドウを閉じられなかった");
            }
        }
    });
    assert!(done.get(), "起動の完了まで進まなかった");
}
