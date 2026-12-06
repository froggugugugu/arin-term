import { describe, expect, it } from "vitest";

import { buildTerminalMenu } from "./terminalMenu";

describe("buildTerminalMenu", () => {
  it("コピー・ペースト・区切り・すべてを選択の順に並ぶ", () => {
    expect(buildTerminalMenu(true).map((e) => (e.kind === "command" ? e.label : "-"))).toEqual([
      "コピー",
      "ペースト",
      "-",
      "すべてを選択",
    ]);
  });
  it("新しいターミナルを開けるかを渡すと_末尾に区切りと新規ターミナルが付く", () => {
    const rows = (canAdd?: boolean) =>
      buildTerminalMenu(true, canAdd).map((e) => (e.kind === "command" ? [e.label, e.command, e.enabled] : "-"));
    expect(rows(true).slice(4)).toEqual(["-", ["新規ターミナル", "new-terminal", true]]);
    // 見つからないプロジェクトでは出したまま薄くする
    expect(rows(false).slice(4)).toEqual(["-", ["新規ターミナル", "new-terminal", false]]);
    // 渡さなければ足さない(持ち主のプロジェクトが無いターミナル)
    expect(rows()).toHaveLength(4);
  });
  it("選択が無ければコピーだけ選べない", () => {
    const enabled = buildTerminalMenu(false).flatMap((e) => (e.kind === "command" ? [[e.command, e.enabled]] : []));
    expect(enabled).toEqual([
      ["copy", false],
      ["paste", true],
      ["select-all", true],
    ]);
  });
});
