import { describe, expect, it } from "vitest";

import {
  DEFAULT_EDITOR_FONT_STACK,
  DEFAULT_TERMINAL_FONT_STACK,
  editorFontFamily,
  terminalFontFamily,
} from "./fontFamily";

/** tokens.css の中身(型なしの動的 import で読む。interfaceMetrics.test.ts と同じ)。 */
async function readTokensCss(): Promise<string> {
  const load = (name: string) => import(/* @vite-ignore */ name);
  const fs = (await load("node:fs")) as { readFileSync(path: string, encoding: "utf8"): string };
  const path = (await load("node:path")) as { resolve(...parts: string[]): string; dirname(p: string): string };
  const { fileURLToPath } = (await load("node:url")) as { fileURLToPath(url: string): string };
  const here = path.dirname(fileURLToPath((import.meta as unknown as { url: string }).url));
  return fs.readFileSync(path.resolve(here, "../../ui/design/tokens.css"), "utf8");
}

describe("フォントの種類の並び(T56a)", () => {
  it("名前が無ければ既定の並びのまま", () => {
    expect(terminalFontFamily(null)).toBe(DEFAULT_TERMINAL_FONT_STACK);
    expect(editorFontFamily(null)).toBe(DEFAULT_EDITOR_FONT_STACK);
  });

  it("名前は引用符で囲み、既定の並びの前に置く(無いフォントなら次の候補に落ちる)", () => {
    expect(terminalFontFamily("SF Mono")).toBe('"SF Mono", monospace');
    expect(editorFontFamily("ヒラギノ角ゴシック W3")).toBe(`"ヒラギノ角ゴシック W3", ${DEFAULT_EDITOR_FONT_STACK}`);
  });

  it("エディタの既定の並びは tokens.css の --font-family-mono と同じで、--font-family-editor はそれを使う", async () => {
    const css = await readTokensCss();
    expect(css).toContain(`--font-family-mono: ${DEFAULT_EDITOR_FONT_STACK};`);
    expect(css).toContain("--font-family-editor: var(--font-family-mono);");
  });
});
