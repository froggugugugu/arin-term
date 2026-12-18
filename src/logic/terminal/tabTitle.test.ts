import { describe, expect, it } from "vitest";

import { terminalTitle } from "./tabTitle";

describe("タブ名(T57c)", () => {
  it("前面のプロセス名があればそれを出す", () => {
    expect(terminalTitle({ label: "ターミナル 2", processName: "vim" })).toBe("vim");
  });

  it("シェルが前面ならターミナル_N", () => {
    expect(terminalTitle({ label: "ターミナル 2", processName: null })).toBe("ターミナル 2");
  });

  it("空のプロセス名は使わない", () => {
    expect(terminalTitle({ label: "ターミナル 1", processName: "" })).toBe("ターミナル 1");
  });
});
