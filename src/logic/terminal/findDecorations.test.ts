import { describe, expect, it } from "vitest";

import { contrastRatio } from "../appearance/contrast";
import { terminalColors } from "../appearance/terminalPalette";
import { findDecorations } from "./findDecorations";

describe("findDecorations(検索の一致の色。T61a・T56b)", () => {
  it("ダークは M6 の T61a の色のまま", () => {
    expect(findDecorations("dark")).toEqual({
      activeMatchBackground: "#2f6fde",
      activeMatchBorder: "#2f6fde",
      activeMatchColorOverviewRuler: "#2f6fde",
      matchBorder: "#4c9bff",
      matchOverviewRuler: "#4c9bff",
    });
  });

  it("どちらの外観でも #RRGGBB で、今の一致の地の上の文字が読める", () => {
    for (const appearance of ["light", "dark"] as const) {
      const result = findDecorations(appearance);
      for (const value of Object.values(result)) expect(value).toMatch(/^#[0-9a-f]{6}$/iu);
      expect(contrastRatio(result.activeMatchBackground, terminalColors(appearance).foreground)).toBeGreaterThanOrEqual(
        4.5,
      );
    }
  });
});
