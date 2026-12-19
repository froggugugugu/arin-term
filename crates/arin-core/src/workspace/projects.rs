//! `Workspace` のプロジェクトのコマンドの口(計画書 T33c): 登録・色の変更・表示名の変更(T58a)・再リンク・ルートのパス・隠しファイル表示(T38e)。
//! と、ルートへの追従の見回りの口(計画書 T33d): 対象の一覧・追従・見つからない。
//!
//! 入出力はしない。フォルダの正規化・ブックマーク・ID の乱数・ダイアログ・ペーストボード・開いたフォルダの現在位置は
//! 呼び出し側(`src-tauri`)がポート越しに済ませ、結果をここへ渡す。選択(`select_project`)と削除(`remove_project`)は `state.rs`。

use std::path::{Path, PathBuf};

use super::outcome::{AddProjectOutcome, ProjectRoot, WorkspaceError};
use super::state::Workspace;
use crate::paths::RelPath;
use crate::project::{ProjectColor, ProjectError, ProjectId, RootReference};
use crate::terminal::TerminalStatus;

impl Workspace {
    /// フォルダをプロジェクトとして登録する(FR-001)。末尾に足して選び、ルートを cwd にしたタブを 1 枚開く
    /// (計画書 M2 の【仮定】6。シェルは画面が接続したときに起動する)。
    ///
    /// 同じフォルダ(正規化して比べる)が登録済みなら、増やさずタブも開かず既存を選び、
    /// `AddProjectOutcome::AlreadyRegistered` を返す(FR-010。失敗にしない)。
    ///
    /// # Errors
    ///
    /// パスが使えないとき・ゴミ箱の中のとき(`WorkspaceError::Project`)。同じ ID があるとき
    /// (`ProjectError::DuplicateId`。呼び出し側は乱数を取り直す)。どの場合も何も変えない。
    pub fn register_project(
        &mut self,
        id: ProjectId,
        root: RootReference,
    ) -> Result<AddProjectOutcome, WorkspaceError> {
        match self.projects.register(id, root) {
            Ok(project_id) => {
                // 登録したばかりの ID なので必ず開ける。
                let _ = self.add_tab(&project_id);
                Ok(AddProjectOutcome::Added { project_id })
            }
            Err(ProjectError::AlreadyRegistered(project_id)) => {
                // `ProjectStore::register` が既存を選んでいる。カードの選択(`select_project`)と同じ順で、
                // タイル表示ならそのプロジェクトの最初のタイルのページへ移してから表示を合わせ直す
                // (見えたタブのアテンションの印を消す。計画書 T48b。M4 のレビューの S5)。
                self.align_selected_project_to_tiles();
                self.sync_display();
                Ok(AddProjectOutcome::AlreadyRegistered { project_id })
            }
            Err(e) => Err(e.into()),
        }
    }

    /// 色を変える(FR-059)。
    ///
    /// # Errors
    ///
    /// その ID のプロジェクトが無いとき(`ProjectError::NotFound`)。
    pub fn set_project_color(
        &mut self,
        id: &ProjectId,
        color: ProjectColor,
    ) -> Result<(), ProjectError> {
        self.projects.set_color(id, color)
    }

    /// 表示名を変える(T58a、FR-005)。前後の空白を除き、空ならフォルダ名に戻す(`customName` を `null`)。
    /// 写しの `name` と保存する内容(`customName`)が変わる(写しを送り保存を予約するのは呼び出し側)。
    /// ルートのフォルダ名は変えない。見つからないプロジェクトでも変えられる。
    ///
    /// # Errors
    ///
    /// その ID のプロジェクトが無いとき(`ProjectError::NotFound`)、名前に制御文字があるとき・長すぎるとき。
    /// どの場合も何も変えない。
    pub fn rename_project(&mut self, id: &ProjectId, name: &str) -> Result<(), ProjectError> {
        self.projects.rename(id, name)
    }

    /// 隠しファイル表示を切り替える(FR-017、計画書 T38e)。写しの `showHidden` と保存する内容が変わる
    /// (写しを送り保存を予約するのは呼び出し側)。見つからないプロジェクトでも変えられる。
    ///
    /// # Errors
    ///
    /// その ID のプロジェクトが無いとき(`ProjectError::NotFound`。何も変えない)。
    pub fn set_project_show_hidden(
        &mut self,
        id: &ProjectId,
        show_hidden: bool,
    ) -> Result<(), ProjectError> {
        self.projects.set_show_hidden(id, show_hidden)
    }

    /// ツリーの展開中のフォルダ(保存値。浅い順。FR-020、計画書 T59a)。画面が起動後に初めてツリーを出すときに読む。
    ///
    /// # Errors
    ///
    /// その ID のプロジェクトが無いとき(`ProjectError::NotFound`)。
    pub fn tree_expanded(&self, id: &ProjectId) -> Result<Vec<RelPath>, ProjectError> {
        self.projects
            .get(id)
            .map(|p| p.expanded().to_vec())
            .ok_or_else(|| ProjectError::NotFound(id.clone()))
    }

    /// ツリーの展開中のフォルダを置き換える(FR-020、計画書 T59a)。ルートと重なりを除き、浅い順に並べて上限までにする
    /// (`project::normalize_expanded`)。変わったら `true`(呼び出し側が保存を予約する)。写しには載らない。
    ///
    /// # Errors
    ///
    /// その ID のプロジェクトが無いとき(`ProjectError::NotFound`。何も変えない)。
    pub fn set_tree_expanded(
        &mut self,
        id: &ProjectId,
        expanded: Vec<RelPath>,
    ) -> Result<bool, ProjectError> {
        self.projects.set_expanded(id, expanded)
    }

    /// 本人が選んだフォルダにつなぎ直す(FR-007 の再リンク)。ID・色・並び順・表示名を保ち、見つからない状態を解く。
    /// タブは開かない(計画書 M2 の【仮定】6。0 枚から ⌘T)。まだシェルを起動していないタブは、つなぎ直した先で始める。
    ///
    /// # Errors
    ///
    /// その ID が無いとき、パスが使えないとき、ゴミ箱の中のとき、別のプロジェクトのフォルダと同じとき
    /// (`ProjectError::AlreadyRegistered`)。どの場合も何も変えない。
    pub fn relink_project(
        &mut self,
        id: &ProjectId,
        root: RootReference,
    ) -> Result<(), WorkspaceError> {
        self.projects.relink(id, root)?;
        self.retarget_unstarted_tabs(id);
        Ok(())
    }

    /// 見回りの対象(全プロジェクトのルートの参照と、見つからないかどうか。並び順のとおり。計画書 T33d)。
    #[must_use]
    pub fn project_roots(&self) -> Vec<ProjectRoot> {
        self.projects
            .projects()
            .iter()
            .map(|p| ProjectRoot {
                id: p.id().clone(),
                root: p.root().clone(),
                missing: p.is_missing(),
            })
            .collect()
    }

    /// 見回りが読んだブランチ名を当てる(FR-011、計画書 T57e)。`observed` は (ID, ブランチ名。git でなければ `None`)。
    /// 無い ID は無視し、一覧に無くなったプロジェクトの値は捨てる。どれかが変わったら `true`(このときだけ写しを送る)。
    /// 保存しない表示値。
    pub fn apply_branches(&mut self, observed: &[(ProjectId, Option<String>)]) -> bool {
        let projects = &self.projects;
        self.branches.retain(|id, _| projects.get(id).is_some());
        let mut changed = false;
        for (id, branch) in observed {
            if self.projects.get(id).is_none() {
                continue;
            }
            let before = self.branches.get(id);
            if before == branch.as_ref() {
                continue;
            }
            match branch {
                Some(name) => self.branches.insert(id.clone(), name.clone()),
                None => self.branches.remove(id),
            };
            changed = true;
        }
        changed
    }

    /// 見回りやブックマークの解決で分かったいまの位置に追従する(FR-007。本人の再リンクは `relink_project`)。
    /// ID・色・並び順・タブを保ち、見つからない状態を解く。ゴミ箱の中なら、ルートは変えずに見つからないにする。
    /// タブは開かない。まだシェルを起動していないタブは、新しいルートで始める。
    ///
    /// `expected` は見回りが調べたときのルートのパス。いまのパスと違えば(調べているあいだに再リンクされた)何もしない。
    /// 何かが変わったら `true`(呼び出し側が写しを送る)。
    ///
    /// # Errors
    ///
    /// その ID が無いとき、パスが使えないとき、別のプロジェクトのフォルダと同じとき
    /// (`ProjectError::AlreadyRegistered`)。どの場合も何も変えない。
    pub fn follow_project_root(
        &mut self,
        id: &ProjectId,
        expected: &Path,
        root: RootReference,
    ) -> Result<bool, WorkspaceError> {
        let project = self
            .projects
            .get(id)
            .ok_or_else(|| ProjectError::NotFound(id.clone()))?;
        if project.path() != expected {
            return Ok(false);
        }
        let before = (project.root().clone(), project.is_missing());
        self.projects.update_root(id, root)?;
        let Some(project) = self.projects.get(id) else {
            return Ok(false);
        };
        let moved = project.path() != before.0.last_known_path();
        let changed = (project.root().clone(), project.is_missing()) != before;
        if moved {
            self.retarget_unstarted_tabs(id);
        }
        Ok(changed)
    }

    /// 見回りでルートが取れなくなったとき、見つからない状態にする(FR-007。カードとタブは残す。C-06)。
    /// `expected` は `follow_project_root` と同じ。既に見つからない・いまのパスと違うときは何もせず `false`。
    ///
    /// # Errors
    ///
    /// その ID のプロジェクトが無いとき(`ProjectError::NotFound`)。
    pub fn mark_project_missing(
        &mut self,
        id: &ProjectId,
        expected: &Path,
    ) -> Result<bool, ProjectError> {
        let project = self
            .projects
            .get(id)
            .ok_or_else(|| ProjectError::NotFound(id.clone()))?;
        if project.path() != expected || project.is_missing() {
            return Ok(false);
        }
        self.projects.mark_missing(id)?;
        Ok(true)
    }

    /// まだシェルを起動していないタブ(起動に失敗したものを含む)の cwd を、いまのルートにする。
    fn retarget_unstarted_tabs(&mut self, id: &ProjectId) {
        let Some(path) = self.projects.get(id).map(|p| p.path().to_path_buf()) else {
            return;
        };
        let tabs: Vec<_> = self
            .tabs
            .tabs(id)
            .iter()
            .map(|tab| tab.id.clone())
            .collect();
        for tab in tabs {
            if let Some(entry) = self.terminals.get_mut(&tab)
                && matches!(
                    entry.status,
                    TerminalStatus::NotStarted | TerminalStatus::Failed { .. }
                )
            {
                entry.cwd.clone_from(&path);
            }
        }
    }

    /// ルートの絶対パス(最後に分かっていたもの。「絶対パスをコピー」に使う。FR-064)。選択は変えない。
    ///
    /// # Errors
    ///
    /// その ID のプロジェクトが無いとき(`ProjectError::NotFound`)。
    pub fn project_root_path(&self, id: &ProjectId) -> Result<PathBuf, ProjectError> {
        self.projects
            .get(id)
            .map(|p| p.path().to_path_buf())
            .ok_or_else(|| ProjectError::NotFound(id.clone()))
    }
}
