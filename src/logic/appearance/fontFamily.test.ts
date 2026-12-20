import { describe, expect, it } from "vitest";

import {
  DEFAULT_EDITOR_FONT_STACK,
  DEFAULT_TERMINAL_FONT_STACK,
  FORBIDDEN_FONT_CHARS,
  isAcceptableFontName,
  MAX_FONT_FAMILY_CHARS,
  editorFontFamily,
  terminalFontFamily,
} from "./fontFamily";

/** tokens.css の中身(型なしの動的 import で読む。interfaceMetrics.test.ts と同じ)。 */
async function readTokensCss(): Promise<string> {
  return readRepoFile("../../ui/design/tokens.css");
}

/** このフォルダからの相対パスのファイルの中身(型なしの動的 import で読む)。 */
async function readRepoFile(relative: string): Promise<string> {
  const load = (name: string) => import(/* @vite-ignore */ name);
  const fs = (await load("node:fs")) as { readFileSync(path: string, encoding: "utf8"): string };
  const path = (await load("node:path")) as { resolve(...parts: string[]): string; dirname(p: string): string };
  const { fileURLToPath } = (await load("node:url")) as { fileURLToPath(url: string): string };
  const here = path.dirname(fileURLToPath((import.meta as unknown as { url: string }).url));
  return fs.readFileSync(path.resolve(here, relative), "utf8");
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

describe("フォント名の画面の側の検査(二重の防御。Rust の layout::font_family と同じ規則)", () => {
  it("使えない文字・表示できない文字・長すぎる名前は既定の並びにする", () => {
    for (const name of [
      'a"b',
      "a'b",
      "a;b",
      "a{b",
      "a}b",
      "a(b",
      "a)b",
      "a,b",
      "a<b",
      "a>b",
      "a/b",
      "a*b",
      "a\\b",
      "a\nb",
      "a\u007fb",
      "a\u0085b",
      "a\u200bb",
      "a\u202eb",
      "a\u2066b",
      "a\u2028b",
      "a\ufeffb",
      "",
      "あ".repeat(MAX_FONT_FAMILY_CHARS + 1),
    ]) {
      expect(isAcceptableFontName(name), JSON.stringify(name)).toBe(false);
      expect(terminalFontFamily(name)).toBe(DEFAULT_TERMINAL_FONT_STACK);
      expect(editorFontFamily(name)).toBe(DEFAULT_EDITOR_FONT_STACK);
    }
  });

  it("ふつうの名前・上限ちょうどの長さ(文字数で数える)は通す", () => {
    for (const name of ["SF Mono", "ヒラギノ角ゴシック W3", "Fira Code-Retina", "😀".repeat(MAX_FONT_FAMILY_CHARS)]) {
      expect(isAcceptableFontName(name), name).toBe(true);
    }
  });

  it("使えない文字の一覧と長さの上限は Rust と同じ", async () => {
    const rust = await readRepoFile("../../../crates/arin-core/src/layout/font_family.rs");
    const max = /pub const MAX_FONT_FAMILY_CHARS: usize = (\d+);/.exec(rust);
    expect(Number(max?.[1])).toBe(MAX_FONT_FAMILY_CHARS);
    const list = /const FORBIDDEN: &\[char\] = &\[([^\]]*)\];/s.exec(rust)?.[1] ?? "";
    const chars = [...list.matchAll(/'(\\.|[^'\\])'/g)].map((m) => (m[1] === "\\\\" ? "\\" : m[1]?.replace(/^\\/, "")));
    expect(chars.length).toBeGreaterThan(0);
    expect([...chars].sort()).toEqual([...FORBIDDEN_FONT_CHARS].sort());
  });
});
