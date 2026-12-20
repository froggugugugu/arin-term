// ツリーのメニューの「このアプリケーションで開く」の候補(T59f。FR-034)。
//
// ファイル 1 つのメニューを開いたときだけ、Rust にそのファイルを開けるアプリを問い合わせる(表示名と Rust が振った番号だけが
// 届く。アプリのパスは届かない)。届くまでは「読み込み中…」。メニューを開き直すたびに問い合わせ直す(番号は問い合わせごと)。
// 届く前にメニューが閉じた・別の場所で開き直したら、遅れて届いた答えは捨てる。

import { useEffect, useState } from "react";

import type { OpenWithMenuState } from "../../logic/menu/treeMenu";
import type { Actions } from "../../state/actions";

const LOADING: OpenWithMenuState = { state: "loading" };

/**
 * path はメニューの相手のファイル(ファイル 1 つでなければ null。そのときは問い合わせない)。menu は開いているメニュー
 * (同じものかを見分けるのに使う)。
 */
export function useOpenWithApps(
  actions: Pick<Actions, "listOpenWithApps">,
  projectId: string,
  path: string | null,
  menu: object | null,
): OpenWithMenuState | undefined {
  const [state, setState] = useState<{ menu: object; value: OpenWithMenuState } | null>(null);
  useEffect(() => {
    if (menu === null || path === null) return;
    let current = true;
    setState({ menu, value: LOADING });
    void actions.listOpenWithApps(projectId, path).then((apps) => {
      if (current) setState({ menu, value: { state: "ready", apps } });
    });
    return () => {
      current = false;
    };
  }, [actions, projectId, path, menu]);
  if (menu === null || path === null) return undefined;
  return state?.menu === menu ? state.value : LOADING;
}
