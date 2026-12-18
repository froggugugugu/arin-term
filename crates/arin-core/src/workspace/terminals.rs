//! `Workspace` のターミナルの規則: 接続・入力・寸法・シェルの終了の判定と、タブの追加・閉じる・切替
//! (設計書 §7.1「ターミナルの起動」、FR-039・FR-040・FR-044)。
//!
//! 起動の仕様は cwd(プロジェクトのルート)と親の環境変数から組み立てる。
//! シェルが終わったタブは閉じる(§15.2 #3 の A)。
//! タブが増減・切り替わる口は、最後に表示の状態を合わせ直す(`sync_display`。ページはフォーカス中のタイルに付いていく。計画書 T46b)。

use std::path::{Path, PathBuf};

use super::outcome::WorkspaceError;
use super::state::{TerminalEntry, Workspace};
use crate::ports::ChildExit;
use crate::project::{ProjectError, ProjectId};
use crate::terminal::{
    ShellLaunchSpec, TerminalError, TerminalId, TerminalStatus, TerminalTab, sanitize_process_name,
};

/// 接続のコマンドで行うこと。
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ConnectPlan {
    /// この仕様でシェルを起動する(最初の接続、または前回の起動の失敗のあと)。
    Spawn(ShellLaunchSpec),
    /// 起動済み。出力の送り先だけを付け替える(画面の再読み込みなど)。
    Reattach,
}

impl Workspace {
    /// 接続のコマンドで行うことを決める。
    ///
    /// 起動していない(または前回失敗した)なら、`shell` と `system_locale` で起動の仕様を組み立てる。
    /// 組み立てられなければ状態を `Failed` にして理由を返す。起動できたかの反映は `mark_running` / `mark_failed`。
    ///
    /// # Errors
    ///
    /// ID が無いとき、シェルが終わっているとき、起動の仕様を組み立てられないとき。
    pub fn plan_connect(
        &mut self,
        id: &TerminalId,
        shell: &Path,
        system_locale: Option<&str>,
    ) -> Result<ConnectPlan, TerminalError> {
        let parent_env = &self.parent_env;
        let entry = find_mut(&mut self.terminals, id)?;
        match entry.status {
            TerminalStatus::Running => Ok(ConnectPlan::Reattach),
            TerminalStatus::Exited { .. } => Err(TerminalError::Exited(id.clone())),
            TerminalStatus::NotStarted | TerminalStatus::Failed { .. } => {
                match ShellLaunchSpec::new(
                    shell,
                    &entry.cwd,
                    parent_env.iter().cloned(),
                    system_locale,
                ) {
                    Ok(spec) => Ok(ConnectPlan::Spawn(spec)),
                    Err(e) => {
                        entry.status = TerminalStatus::Failed {
                            message: e.to_string(),
                        };
                        Err(e.into())
                    }
                }
            }
        }
    }

    /// シェルを起動できた。
    ///
    /// # Errors
    ///
    /// ID が無いとき。
    pub fn mark_running(&mut self, id: &TerminalId) -> Result<(), TerminalError> {
        find_mut(&mut self.terminals, id)?.status = TerminalStatus::Running;
        Ok(())
    }

    /// シェルを起動できなかった。`message` は画面に出す理由。
    ///
    /// # Errors
    ///
    /// ID が無いとき。
    pub fn mark_failed(
        &mut self,
        id: &TerminalId,
        message: impl Into<String>,
    ) -> Result<(), TerminalError> {
        find_mut(&mut self.terminals, id)?.status = TerminalStatus::Failed {
            message: message.into(),
        };
        Ok(())
    }

    /// シェルが終わった。`exit` は終わり方(確かめられなかったときは `None`)。
    ///
    /// `Running` のときだけ `Exited` にしてからタブを閉じ、閉じたタブを返す(セッションの後片付けは呼び出し側)。
    /// タイル表示でフォーカス中のタイルが無くなれば、近くのタイルへ移す(`close_terminal` と同じ)。
    /// それ以外(ID が無い、既に終わっている)は何もせず `None` を返す。
    pub fn mark_exited(&mut self, id: &TerminalId, exit: Option<ChildExit>) -> Option<TerminalTab> {
        let entry = self.terminals.get_mut(id)?;
        if entry.status != TerminalStatus::Running {
            return None;
        }
        entry.status = match exit {
            Some(exit) => TerminalStatus::Exited {
                code: Some(exit.exit_code),
                signal: exit.signal,
            },
            None => TerminalStatus::Exited {
                code: None,
                signal: None,
            },
        };
        let position = self.focused_tile_position();
        let tab = self.tabs.close(id).ok()?;
        self.terminals.remove(id);
        self.refocus_lost_tile(position);
        self.sync_display();
        Some(tab)
    }

    /// 入力を書き込めるか(シェルが動いているときだけ)。
    ///
    /// # Errors
    ///
    /// ID が無いとき、まだ起動していないとき、シェルが終わっているとき。
    pub fn check_input(&self, id: &TerminalId) -> Result<(), TerminalError> {
        match &find(self, id)?.status {
            TerminalStatus::Running => Ok(()),
            TerminalStatus::Exited { .. } => Err(TerminalError::Exited(id.clone())),
            TerminalStatus::NotStarted | TerminalStatus::Failed { .. } => {
                Err(TerminalError::NotStarted(id.clone()))
            }
        }
    }

    /// 寸法を変えるか。動いていれば `true`、終わっていれば `false`(何もしない。失敗にもしない)。
    ///
    /// # Errors
    ///
    /// ID が無いとき、まだ起動していないとき(初めの寸法は接続のコマンドで渡す)。
    pub fn check_resize(&self, id: &TerminalId) -> Result<bool, TerminalError> {
        match &find(self, id)?.status {
            TerminalStatus::Running => Ok(true),
            TerminalStatus::Exited { .. } => Ok(false),
            TerminalStatus::NotStarted | TerminalStatus::Failed { .. } => {
                Err(TerminalError::NotStarted(id.clone()))
            }
        }
    }

    /// 見回りが調べた前面の結果を当てる(FR-012、計画書 T57b)。`observed` は (ID, シェル以外が前面か) の並びで、
    /// 調べられなかったターミナルは含めない(印はそのまま)。無い ID は無視する。どれかが変わったら `true`
    /// (このときだけ写しを送る)。保存しない表示値。
    pub fn apply_running(&mut self, observed: &[(TerminalId, bool)]) -> bool {
        let mut changed = false;
        for (id, running) in observed {
            changed |= self.tabs.set_running(id, *running);
        }
        changed
    }

    /// 見回りが調べた前面のプロセス名を当てる(FR-046、計画書 T57c)。名前は整えてから当てる
    /// (`sanitize_process_name`。シェルが前面なら `None` を渡す)。調べられなかったものは渡さない(名前はそのまま)。
    /// 無い ID は無視する。どれかが変わったら `true`(呼び出し側が写しを送る)。
    pub fn apply_process_names(&mut self, observed: &[(TerminalId, Option<String>)]) -> bool {
        let mut changed = false;
        for (id, name) in observed {
            let name = name.as_deref().and_then(sanitize_process_name);
            changed |= self.tabs.set_process_name(id, name);
        }
        changed
    }

    /// タブ名を手で変える(T57d、FR-046)。前後の空白を除き、空なら自動の名前(「ターミナル N」)に戻す。
    /// 写しの `label`・`customLabel` と終了の確認の一覧の名前が変わる(写しを送るのは呼び出し側)。保存しない。
    ///
    /// # Errors
    ///
    /// その ID のタブが無いとき、名前に制御文字があるとき・長すぎるとき。どの場合も何も変えない。
    pub fn rename_terminal(&mut self, id: &TerminalId, name: &str) -> Result<(), TerminalError> {
        self.tabs.rename(id, name)
    }

    /// その ID のターミナルがあるか。
    ///
    /// # Errors
    ///
    /// ID が無いとき。
    pub fn check_exists(&self, id: &TerminalId) -> Result<(), TerminalError> {
        find(self, id).map(|_| ())
    }

    /// プロジェクトに新しいタブを開く(FR-039・FR-044)。末尾に足して表示中にし、cwd はルート。0 枚からも開ける。
    ///
    /// # Errors
    ///
    /// プロジェクトが無いとき(`WorkspaceError::Project`)、ルートが見つからないとき(`WorkspaceError::RootMissing`)。
    pub fn open_terminal(&mut self, project: &ProjectId) -> Result<TerminalId, WorkspaceError> {
        let found = self
            .projects
            .get(project)
            .ok_or_else(|| ProjectError::NotFound(project.clone()))?;
        if found.is_missing() {
            return Err(WorkspaceError::RootMissing(project.clone()));
        }
        self.add_tab(project)
            .ok_or_else(|| ProjectError::NotFound(project.clone()).into())
    }

    /// 選択中のプロジェクトに新しいタブを開く(`open_terminal` と同じ。⌘T と `new_terminal` のコマンド)。
    ///
    /// # Errors
    ///
    /// プロジェクトを選んでいないとき(`WorkspaceError::NoProjectSelected`)、ルートが見つからないとき
    /// (`WorkspaceError::RootMissing`)。
    pub fn open_terminal_in_selected(&mut self) -> Result<TerminalId, WorkspaceError> {
        let project = self
            .projects
            .selected()
            .cloned()
            .ok_or(WorkspaceError::NoProjectSelected)?;
        self.open_terminal(&project)
    }

    /// プロジェクトを選んでから、そこに新しいタブを開く(カードのメニューの「新規ターミナル」)。選んでいない
    /// プロジェクトにも開け、開いたタブがすぐ見える(タイル表示ではそのタイルにフォーカスが移る)。
    /// 開けないときは選択も変えない。
    ///
    /// # Errors
    ///
    /// プロジェクトが無いとき(`WorkspaceError::Project`)、ルートが見つからないとき(`WorkspaceError::RootMissing`)。
    pub fn open_terminal_selecting(
        &mut self,
        project: &ProjectId,
    ) -> Result<TerminalId, WorkspaceError> {
        let found = self
            .projects
            .get(project)
            .ok_or_else(|| ProjectError::NotFound(project.clone()))?;
        if found.is_missing() {
            return Err(WorkspaceError::RootMissing(project.clone()));
        }
        self.projects.select(project)?;
        self.add_tab(project)
            .ok_or_else(|| ProjectError::NotFound(project.clone()).into())
    }

    /// プロジェクトを選んでから、`cwd` を作業フォルダにした新しいタブを開く(ツリーのメニューの「新規ターミナル」)。
    /// `cwd` はルートの中のフォルダの絶対パス(範囲の検査は呼び出し側が済ませる。ここでは入出力をしない)。
    /// ほかは `open_terminal_selecting` と同じ。保存はしないので、次の起動ではルートで開く。
    ///
    /// # Errors
    ///
    /// プロジェクトが無いとき(`WorkspaceError::Project`)、ルートが見つからないとき(`WorkspaceError::RootMissing`)。
    pub fn open_terminal_selecting_at(
        &mut self,
        project: &ProjectId,
        cwd: PathBuf,
    ) -> Result<TerminalId, WorkspaceError> {
        let found = self
            .projects
            .get(project)
            .ok_or_else(|| ProjectError::NotFound(project.clone()))?;
        if found.is_missing() {
            return Err(WorkspaceError::RootMissing(project.clone()));
        }
        self.projects.select(project)?;
        self.add_tab_at(project, cwd)
            .ok_or_else(|| ProjectError::NotFound(project.clone()).into())
    }

    /// 選択中のプロジェクトの表示中のターミナルのタブ。選んでいない・0 枚なら `None`。
    /// 表示中がエディタのときもターミナルを返す(⌘W の対象は `active_tab`。ADR-015 の 3)。
    #[must_use]
    pub fn active_terminal(&self) -> Option<TerminalId> {
        let project = self.projects.selected()?;
        self.tabs.active(project).cloned()
    }

    /// タブを閉じ、閉じたタブを返す(FR-044)。表示中だったなら右隣(無ければ左)が表示中になる。最後の 1 枚なら 0 枚。
    /// タイル表示(拡大中を含む)で、選択中のプロジェクトのタブが 0 枚になりほかにタイルが残っていれば、閉じたタイルが
    /// あった位置のタイル(末尾だったら 1 つ前)にフォーカスを移す(そのプロジェクトが選ばれる。M4 のレビューの S4)。
    /// セッションの後片付けは呼び出し側。
    ///
    /// # Errors
    ///
    /// その ID のタブが無いとき(`TerminalError::NotFound`)。
    pub fn close_terminal(&mut self, id: &TerminalId) -> Result<TerminalTab, TerminalError> {
        let position = self.focused_tile_position();
        let tab = self.tabs.close(id)?;
        self.terminals.remove(id);
        self.refocus_lost_tile(position);
        self.sync_display();
        Ok(tab)
    }

    /// そのタブを表示中にする。そのプロジェクトの表示中のエディタは隠す(閉じない。ADR-015 の 3)。
    ///
    /// # Errors
    ///
    /// その ID のタブが無いとき(`TerminalError::NotFound`)。
    pub fn activate_terminal(&mut self, id: &TerminalId) -> Result<(), TerminalError> {
        self.tabs.activate(id)?;
        if let Some(project) = self.tabs.tab(id).map(|tab| tab.project.clone()) {
            self.hide_editor_of(&project);
        }
        self.sync_display();
        Ok(())
    }

    /// 選択中のプロジェクトの次のタブを表示中にし、その ID を返す。末尾の次は先頭。選んでいない・0 枚なら `None`。
    /// ターミナルだけを回り、表示中のエディタは隠す(エディタも回るのは `select_next_tab`。ADR-015 の 3)。
    pub fn select_next_terminal(&mut self) -> Option<TerminalId> {
        let project = self.projects.selected().cloned()?;
        let next = self.tabs.select_next(&project);
        if next.is_some() {
            self.hide_editor_of(&project);
        }
        self.sync_display();
        next
    }

    /// 選択中のプロジェクトの前のタブを表示中にし、その ID を返す。先頭の前は末尾。選んでいない・0 枚なら `None`。
    /// ターミナルだけを回り、表示中のエディタは隠す(エディタも回るのは `select_previous_tab`)。
    pub fn select_previous_terminal(&mut self) -> Option<TerminalId> {
        let project = self.projects.selected().cloned()?;
        let previous = self.tabs.select_previous(&project);
        if previous.is_some() {
            self.hide_editor_of(&project);
        }
        self.sync_display();
        previous
    }
}

fn find<'a>(ws: &'a Workspace, id: &TerminalId) -> Result<&'a TerminalEntry, TerminalError> {
    ws.terminals
        .get(id)
        .ok_or_else(|| TerminalError::NotFound(id.clone()))
}

fn find_mut<'a>(
    terminals: &'a mut std::collections::HashMap<TerminalId, TerminalEntry>,
    id: &TerminalId,
) -> Result<&'a mut TerminalEntry, TerminalError> {
    terminals
        .get_mut(id)
        .ok_or_else(|| TerminalError::NotFound(id.clone()))
}
