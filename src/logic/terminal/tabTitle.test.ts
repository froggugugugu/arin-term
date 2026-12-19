import { describe, expect, it } from "vitest";

import { terminalTitle } from "./tabTitle";

describe("タブ名(T57c)", () => {
  it("前面のプロセス名があればそれを出す", () => {
    expect(terminalTitle({ label: "ターミナル 2", customLabel: false, processName: "vim" })).toBe("vim");
  });

  it("シェルが前面ならターミナル_N", () => {
    expect(terminalTitle({ label: "ターミナル 2", customLabel: false, processName: null })).toBe("ターミナル 2");
  });

  it("空のプロセス名は使わない", () => {
    expect(terminalTitle({ label: "ターミナル 1", customLabel: false, processName: "" })).toBe("ターミナル 1");
  });

  it("手で付けた名前は前面のプロセス名より先(T57d)", () => {
    expect(terminalTitle({ label: "ビルド", customLabel: true, processName: "node" })).toBe("ビルド");
    expect(terminalTitle({ label: "ビルド", customLabel: true, processName: null })).toBe("ビルド");
  });
});
