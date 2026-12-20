//! Arin の組み立て(設計書 §11)。
//!
//! ここでは部品を生成して渡すことだけを行い、規則を書かない。
//! 置き場所と起動の通知先を管理状態に登録し、起動時に状態ファイルを読んで(`persistence.rs`)`Workspace` と
//! セッション管理と保存のスレッドとプロジェクトの操作(`projects.rs`)とルートへの追従の見回り(`patrol.rs`)を作って登録し、
//! ツリーの操作(`tree.rs`)とファイル操作(`fileops.rs`。切り取りの状態をアプリに 1 つ持つ)と、選択中のプロジェクトのツリーの監視の張り替え(`tree_watch.rs`。写しを送るたびに張り替えを頼む)を登録し、
//! デスクトップとパスの操作(`commands/desktop.rs`。Finder で表示・開く・パスのコピー・ターミナルへの挿入)と
//! Markdown の文書の操作(`commands/editor.rs`。開く・保存・外の変更の確認。ADR-015)を登録し、
//! 設定ファイルを読んで(`settings.rs`)ショートカットの表(`menu::Shortcuts`。メニューバーと `get_shortcuts` が同じものを見る)と
//! 設定の知らせ(`settings::AppSettings`)を登録し、状態フォルダの監視(`settings_watch.rs`。`settings.toml` の保存で読み直す)を起動し、
//! コマンドとメニューバー(`menu.rs`。項目が選ばれたときも `menu.rs`)と終了の確認の状態(`lifecycle.rs`)を登録して
//! tauri.conf.json のウィンドウを 1 枚出す。Finder からのドロップは `lifecycle.rs` が受ける。

mod commands;
pub mod diagnostics;
pub mod events;
pub mod external_drop;
pub mod fileops;
pub mod launch;
pub mod lifecycle;
pub mod menu;
pub mod notifications;
pub mod patrol;
pub mod persistence;
pub mod projects;
pub mod sessions;
pub mod settings;
pub mod settings_watch;
pub mod status_patrol;
pub mod tree;
pub mod tree_watch;
pub mod update;
pub mod verify_log;

use std::path::PathBuf;
use std::sync::{Arc, OnceLock};

use arin_core::layout::theme::ThemeMode;
use arin_core::persistence::codec::encode;
use arin_core::ports::PtyPort;
use arin_core::ports::desktop::DesktopPort;
use arin_core::ports::fs::FileSystemPort;
use arin_core::ports::pasteboard::FilePasteboardPort;
use arin_core::ports::watch::WatcherPort;
use arin_core::tree::TreeChange;
use arin_core::workspace::{AppSnapshot, Workspace};
use arin_platform::desktop::{MacDesktop, MacFilePasteboard};
use arin_platform::fs::{LocalDocuments, LocalFileSystem};
use arin_platform::git::FsGitInfo;
use arin_platform::notification::MacNotifications;
use arin_platform::pty::{FALLBACK_SHELL, NativePty, default_shell, system_locale};
use arin_platform::release::CurlReleases;
use arin_platform::watch::FsEventsWatcher;
use tauri::{Builder, Emitter, Manager, Runtime};

pub use crate::commands::app::SNAPSHOT_EVENT;
use crate::commands::desktop::Desktop;
use crate::commands::editor::Editors;
use crate::events::TREE_CHANGED_EVENT;
use crate::fileops::FileOps;
use crate::launch::LaunchConfig;
use crate::lifecycle::{FirstOutputNotice, QuitGate, ReadyNotice};
use crate::menu::Shortcuts;
use crate::patrol::{PATROL_INTERVAL, PatrolThread, RootPatrol};
use crate::persistence::{Persistence, PersistencePorts, load_startup};
use crate::projects::{FolderPicker, NativeFolderPicker, ProjectPorts, Projects};
use crate::sessions::{SessionConfig, SessionRegistry, ShellDefaults, ShellProbe};
use crate::settings::AppSettings;
use crate::settings_watch::SettingsWatch;
use crate::status_patrol::StatusPatrol;
use crate::tree::Tree;
use crate::tree_watch::{TreeChangeSink, TreeWatch};

/// アプリの組み立て。ランタイムを型引数で受け取り、テストでは模擬ランタイムに差し替える。
///
/// 起動時の設定(`LaunchConfig`)は引数で受け取る。環境変数を読むのは `run` の側だけ。
/// PTY は OS の PTY(`NativePty`)、シェルはユーザー情報に登録された既定のシェルを使う。
pub fn builder<R: Runtime>(launch: LaunchConfig) -> Builder<R> {
    let user = launch.terminal().user.clone();
    let probe: ShellProbe = Arc::new(move || ShellDefaults {
        shell: user
            .as_deref()
            .map_or_else(|| PathBuf::from(FALLBACK_SHELL), default_shell),
        locale: system_locale(),
    });
    builder_with_pty(launch, Arc::new(NativePty), probe)
}

/// PTY のポートと、シェルと言語設定の取得を差し替えて組み立てる(テスト用。本物は `builder`)。
/// 状態ファイルは置き場所(`launch.paths()`)の OS の実装を使う。
pub fn builder_with_pty<R: Runtime>(
    launch: LaunchConfig,
    pty: Arc<dyn PtyPort>,
    probe: ShellProbe,
) -> Builder<R> {
    let ports = PersistencePorts::native(launch.paths().state_dir().to_path_buf());
    builder_with_ports(launch, pty, probe, ports)
}

/// `builder_with_pty` に加えて、状態の読み書きのポート(状態ファイル・ブックマーク・ルート・時計)も差し替えて組み立てる(テスト用)。
pub fn builder_with_ports<R: Runtime>(
    launch: LaunchConfig,
    pty: Arc<dyn PtyPort>,
    probe: ShellProbe,
    ports: PersistencePorts,
) -> Builder<R> {
    builder_with_project_ports(launch, pty, probe, ports, ProjectPorts::native())
}

/// `builder_with_ports` に加えて、プロジェクトの操作のポート(乱数・ペーストボード・フォルダ選択のダイアログ)も
/// 差し替えて組み立てる(テスト用)。フォルダの正規化とブックマークは `ports` のものを使う。
pub fn builder_with_project_ports<R: Runtime>(
    launch: LaunchConfig,
    pty: Arc<dyn PtyPort>,
    probe: ShellProbe,
    ports: PersistencePorts,
    project_ports: ProjectPorts,
) -> Builder<R> {
    builder_with_file_system(
        launch,
        pty,
        probe,
        ports,
        project_ports,
        Arc::new(LocalFileSystem::with_leftover_report(
            fileops::report_staging_leftover,
        )),
    )
}

/// `builder_with_project_ports` に加えて、ファイルシステムのポート(ツリーの読み込み)も差し替えて組み立てる(テスト用)。
/// 本物は `LocalFileSystem`。監視は本物(`FsEventsWatcher`)。
pub fn builder_with_file_system<R: Runtime>(
    launch: LaunchConfig,
    pty: Arc<dyn PtyPort>,
    probe: ShellProbe,
    ports: PersistencePorts,
    project_ports: ProjectPorts,
    fs: Arc<dyn FileSystemPort>,
) -> Builder<R> {
    builder_with_watcher(
        launch,
        pty,
        probe,
        ports,
        project_ports,
        fs,
        Arc::new(FsEventsWatcher::new()),
    )
}

/// `builder_with_file_system` に加えて、ツリーの監視のポートも差し替えて組み立てる(テスト用)。本物は `FsEventsWatcher`。
/// ファイルのペーストボードは本物(一般のペーストボード)。
pub fn builder_with_watcher<R: Runtime>(
    launch: LaunchConfig,
    pty: Arc<dyn PtyPort>,
    probe: ShellProbe,
    ports: PersistencePorts,
    project_ports: ProjectPorts,
    fs: Arc<dyn FileSystemPort>,
    watcher: Arc<dyn WatcherPort>,
) -> Builder<R> {
    builder_with_tree_ports(
        launch,
        pty,
        probe,
        ports,
        project_ports,
        TreePorts {
            fs,
            watcher,
            file_pasteboard: Arc::new(MacFilePasteboard::general()),
        },
    )
}

/// ツリーとファイル操作のポート(`builder_with_tree_ports` で差し替える)。
pub struct TreePorts {
    /// ファイルシステム(ツリーの読み込みとファイル操作。ゴミ箱を含む)。本物は `LocalFileSystem`。
    pub fs: Arc<dyn FileSystemPort>,
    /// ツリーの監視。本物は `FsEventsWatcher`。
    pub watcher: Arc<dyn WatcherPort>,
    /// ファイルの URL のペーストボード(ツリーのコピー・切り取り・ペースト)。本物は一般のペーストボード
    /// (`MacFilePasteboard::general`)。テストは名前付きのものを渡す。
    pub file_pasteboard: Arc<dyn FilePasteboardPort>,
}

/// `builder_with_watcher` に加えて、ファイルのペーストボードも差し替えて組み立てる(テスト用)。
/// Finder とアプリへの受け渡しは本物(`MacDesktop`)。
pub fn builder_with_tree_ports<R: Runtime>(
    launch: LaunchConfig,
    pty: Arc<dyn PtyPort>,
    probe: ShellProbe,
    ports: PersistencePorts,
    project_ports: ProjectPorts,
    tree_ports: TreePorts,
) -> Builder<R> {
    builder_with_desktop(
        launch,
        pty,
        probe,
        ports,
        project_ports,
        tree_ports,
        Arc::new(MacDesktop::new()),
    )
}

/// `builder_with_tree_ports` に加えて、Finder で表示・既定のアプリで開くのポートも差し替えて組み立てる(テスト用。
/// 自動テストで Finder を開いたりアプリを起動したりしないため)。本物は `MacDesktop`。
/// パスのコピーは `project_ports` の文字列のペーストボードに書く。設定ファイルの監視は本物(`FsEventsWatcher`)。
pub fn builder_with_desktop<R: Runtime>(
    launch: LaunchConfig,
    pty: Arc<dyn PtyPort>,
    probe: ShellProbe,
    ports: PersistencePorts,
    project_ports: ProjectPorts,
    tree_ports: TreePorts,
    desktop: Arc<dyn DesktopPort>,
) -> Builder<R> {
    builder_with_settings_watcher(
        launch,
        pty,
        probe,
        ports,
        project_ports,
        tree_ports,
        desktop,
        Arc::new(FsEventsWatcher::new()),
    )
}

/// `builder_with_desktop` に加えて、設定ファイルの監視(状態フォルダに張る)のポートも差し替えて組み立てる(テスト用。T65c)。
/// 本物は `FsEventsWatcher`。ツリーの監視(`tree_ports.watcher`)とは別に渡す(張った場所の記録が混ざらないように)。
#[allow(clippy::too_many_arguments)] // 差し替えの口を 1 つずつ足してきた組み立ての末端(ほかの `builder_with_*` が呼ぶ)。
pub fn builder_with_settings_watcher<R: Runtime>(
    launch: LaunchConfig,
    pty: Arc<dyn PtyPort>,
    probe: ShellProbe,
    ports: PersistencePorts,
    project_ports: ProjectPorts,
    tree_ports: TreePorts,
    desktop: Arc<dyn DesktopPort>,
    settings_watcher: Arc<dyn WatcherPort>,
) -> Builder<R> {
    let TreePorts {
        fs,
        watcher,
        file_pasteboard,
    } = tree_ports;
    let ready = ReadyNotice::new(launch.ready_marker().map(ToOwned::to_owned));
    let first_output = FirstOutputNotice::new(launch.terminal_marker().map(ToOwned::to_owned));
    let terminal = launch.terminal().clone();
    let desktop_home = terminal.home.clone();
    let state_dir = launch.paths().state_dir().to_path_buf();
    // 設定ファイル(状態フォルダの `settings.toml`。差し替えたら差し替え先だけ)を、メニューを作る前に読む(T65b)。
    // 読むだけで、書き換え・退避はしない。問題は標準エラーに 1 つ 1 行(`[arin:settings]`)。
    let (settings, resolved) = AppSettings::load(launch.paths());
    settings::report(&resolved);
    Builder::<R>::new()
        .manage(launch.paths().clone())
        .manage(ready)
        .manage(first_output)
        .manage(QuitGate::default())
        .manage(external_drop::ExternalDrops::new())
        .manage(ThemeApplier::default())
        // ショートカットの表(T42e)。メニュー(`menu::build`)と `get_shortcuts` がこれを見る。
        // 設定ファイルの値を当てた表(T65b)。動作中の差し替えは `Shortcuts::replace` と `menu::rebuild`(T65c)。
        .manage(Shortcuts::new(resolved.table))
        // 設定の知らせ(`get_settings_notice`)と、読み直し(T65c)のための直前の内容。
        .manage(settings)
        // 「設定ファイルを開く…」が Finder・既定のアプリに渡す口(T65d)。ツリーの「開く」と同じポート。
        .manage(settings::SettingsOpener::new(Arc::clone(&desktop)))
        // 新しい版の確認(ADR-018)。問い合わせは `/usr/bin/curl`、ページはブラウザで開く。
        .manage(update::UpdateChecker::new(
            Arc::new(CurlReleases::new()),
            Arc::clone(&desktop),
        ))
        // アテンションの macOS 通知(T57f、ADR-026)。許可を求めるのは設定画面で ON にしたときだけ。
        .manage(notifications::Notifier::new(Arc::new(MacNotifications::new())))
        .menu(menu::build)
        .on_menu_event(|app, event| menu::on_menu_event(app, event.id().as_ref()))
        .setup(move |app| {
            let version = app.package_info().version.to_string();
            let home = terminal.home.unwrap_or_default();
            let load = load_startup(&ports);
            let workspace = Workspace::restore(version, home, terminal.vars, load.startup);
            let persistence = Persistence::new(load.scheduler, Arc::clone(&ports.clock));
            let needs_save = load.needs_save;
            // いまの状態ファイルの中身とみなすもの。読んだまま変わっていなければ、同じ中身を書き直さない。
            let baseline = if needs_save {
                None
            } else {
                encode(&workspace.persisted_state()).ok()
            };
            let handle = app.handle().clone();
            let saver = persistence.clone();
            // ツリーの監視の張り替え(T42b)。セッション管理を作ったあとに起動するので、受け口からは後で入れたものを使う。
            let tree_watch: Arc<OnceLock<TreeWatch>> = Arc::new(OnceLock::new());
            let rewatch = Arc::clone(&tree_watch);
            let listener = Arc::new(move |snapshot: AppSnapshot| {
                // 画面がまだ無いときなどは送れない。写しは画面が取得のコマンドでも取れるので捨ててよい。
                let _ = handle.emit(SNAPSHOT_EVENT, snapshot);
                // 状態が変わったら保存を予約する。保存する内容が前回と同じなら書かない(`persistence.rs`)。
                saver.mark_changed();
                // 選択・ルート・見つからない・隠しファイル表示が変わっていれば張り替える(待たない。張り替えは専用のスレッド)。
                if let Some(watch) = rewatch.get() {
                    watch.refresh();
                }
            });
            // 検証用の記録は開発ビルドだけ(リリースビルドでは `None`。T23)。
            let sessions = SessionRegistry::with_verify(
                workspace,
                pty,
                probe,
                listener,
                SessionConfig::default(),
                verify_log::default_verify(),
            );
            // 写しに載らない値(ツリーの展開状態)は、写しを送らずに保存だけを予約する。
            let save_only = persistence.clone();
            sessions.set_save_listener(Arc::new(move || save_only.mark_changed()));
            // アテンションの通知の出し口(T57f)。出すかは Workspace が決め、ここは口に渡すだけ。
            let notifier = app.handle().clone();
            sessions.set_notification_sink(Arc::new(move |content| {
                notifications::post(&notifier, &content);
            }));
            // 保存してあるテーマをアプリの外観に当てる(画面が描かれる前。ADR-016)。
            app.state::<ThemeApplier>().apply(sessions.theme());
            let source = sessions.clone();
            persistence.start(
                Arc::clone(&ports.state_file),
                Box::new(move || source.persisted_state()),
                baseline,
            );
            if needs_save {
                persistence.mark_changed();
            }
            let picker: Arc<dyn FolderPicker> = project_ports
                .picker
                .clone()
                .unwrap_or_else(|| Arc::new(NativeFolderPicker::new(app.handle().clone())));
            app.manage(Projects::new(
                sessions.clone(),
                Arc::clone(&ports.roots),
                Arc::clone(&ports.bookmarks),
                Arc::clone(&project_ports.ids),
                Arc::clone(&project_ports.pasteboard),
                picker,
            ));
            app.manage(Tree::new(sessions.clone(), Arc::clone(&fs)));
            app.manage(FileOps::new(
                sessions.clone(),
                Arc::clone(&fs),
                Arc::clone(&file_pasteboard),
            ));
            app.manage(commands::clipboard::Clipboard::new(Arc::clone(
                &project_ports.pasteboard,
            )));
            app.manage(Desktop::new(
                sessions.clone(),
                Arc::clone(&fs),
                Arc::clone(&desktop),
                Arc::clone(&project_ports.pasteboard),
                desktop_home.clone(),
            ));
            // 文書の読み書きは本物(`LocalDocuments`)。テストは一時のプロジェクトのフォルダだけに触れる。
            app.manage(Editors::new(
                sessions.clone(),
                Arc::clone(&fs),
                Arc::new(LocalDocuments::with_leftover_report(
                    commands::editor::report_save_leftover,
                )),
            ));
            let emitter = app.handle().clone();
            let emit: TreeChangeSink = Arc::new(move |change: TreeChange| {
                // 画面が無いときは送れない。画面は表示したときに読み込むので捨ててよい。
                let _ = emitter.emit(TREE_CHANGED_EVENT, change);
            });
            let watch = TreeWatch::spawn(sessions.clone(), watcher, fs, emit)?;
            // 見回りより先に入れる(見回りの追従の写しで張り替えを頼めるように)。
            let _ = tree_watch.set(watch.clone());
            app.manage(watch);
            // ルートへの追従の見回り(1 秒ごと。T33d)。開いたフォルダは見回りのスレッドが持ち、終了時に止める(`lifecycle.rs`)。
            // 同じスレッドでカードの状態(実行中の印 T57b・ブランチ名 T57e。HEAD を読むだけ)も見回る。
            let patrol = PatrolThread::spawn(
                sessions.clone(),
                RootPatrol::new(Arc::clone(&ports.roots), Arc::clone(&ports.bookmarks)),
                StatusPatrol::new(Arc::new(FsGitInfo::new())),
                PATROL_INTERVAL,
            )?;
            app.manage(patrol);
            // 設定ファイルの保存の検知(T65c)。状態フォルダに張り、`settings.toml` が保存されたら読み直して
            // 表・メニュー・画面に反映する。張れなくても起動は続ける(標準エラーに `[arin:settings]` で 1 行)。
            let reloader = app.handle().clone();
            match SettingsWatch::spawn(
                state_dir,
                settings_watcher,
                Arc::new(move || {
                    settings_watch::reload_and_publish(&reloader);
                }),
            ) {
                Ok(watch) => {
                    app.manage(watch);
                }
                Err(e) => eprintln!(
                    "{} 設定ファイルの監視のスレッドを起動できないため、保存しても読み直さない({:?})",
                    settings::DIAGNOSTIC_PREFIX,
                    e.kind()
                ),
            }
            // 設定でオンのときだけ、起動時に新しい版を確かめる(ADR-018。待たない)
            let check_updates = sessions.check_updates();
            app.manage(sessions);
            app.manage(persistence);
            // ターミナルの配色に使う外観はここでは読まない(T56b)。上のテーマの適用はまだ効いておらず、ここで読むと
            // 適用前の古い外観になる。正しい値は、適用のあとに積んだ読み直し(`install_theme_applier`)が届ける。
            if check_updates {
                update::check(app.handle(), false);
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::app::get_app_snapshot,
            commands::app::get_shortcuts,
            commands::app::get_settings_notice,
            commands::app::notify_app_ready,
            commands::app::report_frontend_error,
            commands::app::confirm_quit,
            commands::app::open_settings_file,
            commands::terminal::connect_terminal,
            commands::terminal::write_terminal,
            commands::terminal::ack_terminal_output,
            commands::terminal::resize_terminal,
            commands::terminal::write_terminal_bytes,
            commands::terminal::new_terminal,
            commands::terminal::close_terminal,
            commands::terminal::select_terminal,
            commands::terminal::rename_terminal,
            commands::terminal::move_terminal_tab,
            commands::terminal::close_tabs,
            commands::project::add_project_by_dialog,
            commands::project::select_project,
            commands::project::remove_project,
            commands::project::relink_project,
            commands::project::set_project_color,
            commands::project::rename_project,
            commands::project::copy_project_path,
            commands::project::move_project,
            commands::layout::set_pane_sizes,
            commands::layout::set_sidebar_collapsed,
            commands::layout::set_display_mode,
            commands::layout::focus_terminal,
            commands::layout::next_tile_page,
            commands::layout::previous_tile_page,
            commands::layout::toggle_tile_maximize,
            commands::layout::step_font_size,
            commands::layout::step_translucency,
            commands::layout::reset_appearance,
            commands::layout::set_theme,
            commands::layout::set_middle_click_paste,
            commands::layout::set_terminal_color_scheme,
            commands::layout::set_terminal_font_family,
            commands::notification::set_notifications,
            commands::clipboard::write_clipboard_text,
            commands::clipboard::read_clipboard_text,
            commands::update::get_update_notice,
            commands::update::dismiss_update_notice,
            commands::update::open_release_page,
            commands::update::set_check_updates,
            commands::tree::list_directory,
            commands::tree::new_terminal_at,
            commands::tree::set_show_hidden,
            commands::tree::get_tree_expanded,
            commands::tree::set_tree_expanded,
            commands::fileops::create_entry,
            commands::fileops::rename_entry,
            commands::fileops::move_entry,
            commands::fileops::copy_entry,
            commands::fileops::duplicate_entry,
            commands::fileops::trash_entry,
            commands::fileops::copy_entries,
            commands::fileops::cut_entries,
            commands::fileops::paste_entries,
            commands::fileops::copy_external_drop,
            commands::fileops::register_external_drop,
            commands::fileops::discard_external_drop,
            commands::desktop::reveal_entry,
            commands::desktop::open_entry,
            commands::desktop::list_open_with_apps,
            commands::desktop::open_entry_with,
            commands::desktop::copy_entry_path,
            commands::desktop::copy_entry_paths,
            commands::desktop::insert_entry_path,
            commands::desktop::insert_project_path,
            commands::desktop::open_url,
            commands::editor::open_document,
            commands::editor::save_document,
            commands::editor::check_document,
            commands::editor::adopt_document,
            commands::editor::set_document_dirty,
            commands::editor::select_editor,
            commands::editor::close_editor,
            commands::editor::move_editor_tab,
            commands::editor::set_editor_vim,
        ])
}

/// アプリを起動する。
pub fn run() {
    let launch = match LaunchConfig::from_env() {
        Ok(launch) => launch,
        Err(e) => {
            // 置き場所を決められないまま起動すると、意図しない場所を読み書きしかねないので起動しない。
            eprintln!("Arin を起動できない: {e}");
            std::process::exit(2);
        }
    };
    let app = builder::<tauri::Wry>(launch)
        .build(tauri::generate_context!())
        .expect("Tauri のアプリを組み立てられなかった");
    // 起動時の反映は setup の中(`run` が始まってから)なので、その前に入れておく。
    install_theme_applier(&app);
    apply_window_effects(&app);
    app.run(lifecycle::on_run_event);
}

/// ウィンドウのラベル(`tauri.conf.json` の `app.windows[0].label`)。
const MAIN_WINDOW_LABEL: &str = "main";

/// テーマの選び方をアプリの外観に当てる口(ADR-016)。
///
/// 中身は、本物のランタイムで起動したときだけ `run` が入れる(`install_theme_applier`)。模擬ランタイム
/// (`src-tauri/tests/`)は外観の切替を実装していない(呼ぶと panic する)ので、入れなければ何もしない。
/// テストは記録するだけの中身を入れて、呼ばれた値を確かめられる。
#[derive(Default)]
pub struct ThemeApplier(OnceLock<Box<dyn Fn(ThemeMode) + Send + Sync>>);

impl ThemeApplier {
    /// 当てる処理を入れる。入れられるのは 1 回だけ(2 回目は何もしない)。
    pub fn install(&self, apply: impl Fn(ThemeMode) + Send + Sync + 'static) {
        let _ = self.0.set(Box::new(apply));
    }

    /// 当てる処理が入っているか(本物のランタイムで起動したときだけ真)。
    #[must_use]
    pub fn is_installed(&self) -> bool {
        self.0.get().is_some()
    }

    /// テーマを当てる。処理が入っていなければ何もしない。
    pub fn apply(&self, theme: ThemeMode) {
        if let Some(apply) = self.0.get() {
            apply(theme);
        }
    }
}

/// アプリの外観を替える処理を `ThemeApplier` に入れる。システムなら OS の設定に追従させる。
///
/// macOS ではアプリ全体の外観が替わり、画面(WebView)の `prefers-color-scheme`・ウィンドウのすりガラス・メニューが
/// 一緒に替わる。画面の CSS には切替を書かない(`tokens.css` の media query がそのまま効く)。
fn install_theme_applier(app: &tauri::App) {
    let handle = app.handle().clone();
    app.state::<ThemeApplier>().install(move |theme| {
        handle.set_theme(match theme {
            ThemeMode::System => None,
            ThemeMode::Light => Some(tauri::Theme::Light),
            ThemeMode::Dark => Some(tauri::Theme::Dark),
        });
        // 外観の切替はイベントループで当たるので、そのあとに(同じループの後ろで)ウィンドウの外観を読み直す(T56b)。
        // テーマを替えても OS の外観の通知は来ない(`ThemeChanged` は OS の外観が替わったときだけ)。起動時もここが
        // 唯一の読み取り(setup はシステムのテーマでも `apply` を呼ぶ)。
        // 前提: 切替のあと `window.theme()` が新しい値を返すのは、tauri-runtime-wry 2.13.0 の SetTheme が各ウィンドウの
        // `set_theme` も呼ぶため(tao はウィンドウの外観を覚えて OS の通知でしか更新しない)。Tauri を上げたら確かめる。
        let reader = handle.clone();
        let _ = handle.run_on_main_thread(move || refresh_appearance(&reader));
    });
}

/// ウィンドウの外観を読み、ターミナルの配色に使う外観として当てる(T56b)。読めなければ何もしない。
fn refresh_appearance<R: tauri::Runtime>(app: &tauri::AppHandle<R>) {
    if let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL)
        && let Ok(theme) = window.theme()
    {
        lifecycle::on_window_theme_changed(app, theme);
    }
}

/// ウィンドウの背景に macOS のサイドバーの素材(すりガラス)を重ねる(ADR-010)。
///
/// `tauri.conf.json` の `windowEffects` には書かず、本物のランタイムで起動したときだけここで付ける。
/// 設定に書くと、模擬ランタイム(`src-tauri/tests/`)のウィンドウにも付けようとして落ちるため。
/// 付けられなくても起動は続ける(見た目だけの機能)。
fn apply_window_effects(app: &tauri::App) {
    use tauri::window::{Effect, EffectState, EffectsBuilder};

    let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL) else {
        return;
    };
    let effects = EffectsBuilder::new()
        .effect(Effect::Sidebar)
        .state(EffectState::FollowsWindowActiveState)
        .build();
    if let Err(e) = window.set_effects(effects) {
        eprintln!("[arin:launch] ウィンドウの半透過を付けられなかった: {e}");
    }
}
