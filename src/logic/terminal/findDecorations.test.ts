import { describe, expect, it } from "vitest";

import { findDecorations } from "./findDecorations";

describe("findDecorations(検索の一致の色。T61a)", () => {
  it("トークンの値(#RRGGBB)をそのまま使う", () => {
    const tokens: Record<string, string> = { "--color-highlight": " #2f6fde ", "--color-focus": "#4c9bff" };
    expect(findDecorations((name) => tokens[name] ?? "")).toEqual({
      activeMatchBackground: "#2f6fde",
      activeMatchBorder: "#2f6fde",
      activeMatchColorOverviewRuler: "#2f6fde",
      matchBorder: "#4c9bff",
      matchOverviewRuler: "#4c9bff",
    });
  });

  it("読めない値・#RRGGBB でない値は既定の色にする(xterm.js の addon は #RRGGBB しか受けない)", () => {
    const tokens: Record<string, string> = { "--color-highlight": "rgba(0,0,0,0.5)", "--color-focus": "#abc" };
    const result = findDecorations((name) => tokens[name] ?? "");
    expect(result.activeMatchBackground).toMatch(/^#[0-9a-f]{6}$/iu);
    expect(result.matchBorder).toMatch(/^#[0-9a-f]{6}$/iu);
    expect(findDecorations(() => "").activeMatchBackground).toMatch(/^#[0-9a-f]{6}$/iu);
  });
});
