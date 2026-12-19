import { describe, expect, it } from "vitest";

import { contrastRatio } from "./contrast";
import {
  ANSI_COLOR_NAMES,
  LIGHT_BACKGROUNDS,
  TERMINAL_SURFACE_TOKEN_DEFAULTS,
  terminalColors,
  terminalSurfaceTokens,
} from "./terminalPalette";

/** tokens.css の中身(src/logic は node の型を持たないので、型なしの動的 import で読む。interfaceMetrics.test.ts と同じ)。 */
async function readTokensCss(): Promise<string> {
  const load = (name: string) => import(/* @vite-ignore */ name);
  const fs = (await load("node:fs")) as { readFileSync(path: string, encoding: "utf8"): string };
  const path = (await load("node:path")) as { resolve(...parts: string[]): string; dirname(p: string): string };
  const { fileURLToPath } = (await load("node:url")) as { fileURLToPath(url: string): string };
  const here = path.dirname(fileURLToPath((import.meta as unknown as { url: string }).url));
  return fs.readFileSync(path.resolve(here, "../../ui/design/tokens.css"), "utf8");
}

const HEX = /^#[0-9a-f]{6}([0-9a-f]{2})?$/iu;

describe("terminalColors(ターミナルの配色。T56b)", () => {
  it("ダークは xterm.js の既定の色のまま(M6 までの見た目)", () => {
    const dark = terminalColors("dark");
    expect(dark.foreground).toBe("#ffffff");
    expect(dark.cursor).toBe("#ffffff");
    expect(ANSI_COLOR_NAMES.map((name) => dark[name])).toEqual([
      "#2e3436",
      "#cc0000",
      "#4e9a06",
      "#c4a000",
      "#3465a4",
      "#75507b",
      "#06989a",
      "#d3d7cf",
      "#555753",
      "#ef2929",
      "#8ae234",
      "#fce94f",
      "#729fcf",
      "#ad7fa8",
      "#34e2e2",
      "#eeeeec",
    ]);
  });

  it("どの色も #rrggbb か #rrggbbaa(xterm.js が読める形)", () => {
    for (const appearance of ["light", "dark"] as const) {
      for (const value of Object.values(terminalColors(appearance))) expect(value).toMatch(HEX);
    }
  });

  it("ライトの前景と ANSI の 16 色は、明るい地(白・透過で沈んだ灰)に対してコントラスト比 4.5 以上", () => {
    const light = terminalColors("light");
    for (const background of LIGHT_BACKGROUNDS) {
      for (const name of ["foreground", ...ANSI_COLOR_NAMES] as const) {
        expect(contrastRatio(light[name], background), `${name} on ${background}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it("ライトのカーソルは地から見え、カーソルの上の文字はカーソルから見える", () => {
    const light = terminalColors("light");
    expect(contrastRatio(light.cursor, "#ffffff")).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(light.cursorAccent, light.cursor)).toBeGreaterThanOrEqual(4.5);
  });

  it("ライトの選択の色は前景の文字を隠さない(淡い色)", () => {
    const light = terminalColors("light");
    // 透明度つきの色を白に重ねたときの色で比べる
    const alpha = Number.parseInt(light.selectionBackground.slice(7, 9), 16) / 255;
    const blend = (offset: number) => {
      const c = Number.parseInt(light.selectionBackground.slice(offset, offset + 2), 16);
      return Math.round(255 + (c - 255) * alpha)
        .toString(16)
        .padStart(2, "0");
    };
    const shown = `#${blend(1)}${blend(3)}${blend(5)}`;
    expect(contrastRatio(light.foreground, shown)).toBeGreaterThanOrEqual(4.5);
  });
});

describe("terminalSurfaceTokens(置き場所の地と文字。T56b)", () => {
  it("ダークは tokens.css の既定と同じ", async () => {
    expect(terminalSurfaceTokens("dark")).toEqual(TERMINAL_SURFACE_TOKEN_DEFAULTS);
    const css = await readTokensCss();
    for (const [token, value] of Object.entries(TERMINAL_SURFACE_TOKEN_DEFAULTS)) {
      expect(css).toContain(`${token}: ${value};`);
    }
  });

  it("ライトは白い地と、ライトの前景と同じ文字の色", () => {
    expect(terminalSurfaceTokens("light")).toEqual({
      "--terminal-bg-rgb": "255, 255, 255",
      "--color-terminal-fg": terminalColors("light").foreground,
    });
  });
});
