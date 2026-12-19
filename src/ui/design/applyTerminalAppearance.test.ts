import { describe, expect, it } from "vitest";

import { applyTerminalAppearance } from "./applyTerminalAppearance";

describe("applyTerminalAppearance(ターミナルの地と文字の色を_:root_に当てる。T56b)", () => {
  it("ライトは白い地と暗い文字、ダークは黒い地と白い文字", () => {
    const written = new Map<string, string>();
    const root = { style: { setProperty: (name: string, value: string) => void written.set(name, value) } };

    applyTerminalAppearance(root, "light");
    expect(Object.fromEntries(written)).toEqual({ "--terminal-bg-rgb": "255, 255, 255", "--color-terminal-fg": "#1d1d1f" });

    applyTerminalAppearance(root, "dark");
    expect(Object.fromEntries(written)).toEqual({ "--terminal-bg-rgb": "0, 0, 0", "--color-terminal-fg": "#ffffff" });
  });
});
