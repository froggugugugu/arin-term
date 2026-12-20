import { describe, expect, it } from "vitest";

import { DEFAULT_EDITOR_FONT_STACK } from "../../logic/appearance/fontFamily";
import { applyEditorFont } from "./applyEditorFont";

describe("applyEditorFont(エディタの本文の書体を_:root_に当てる。T56a)", () => {
  it("名前があれば前に足し、無ければ既定の並び", () => {
    const written = new Map<string, string>();
    const root = { style: { setProperty: (name: string, value: string) => void written.set(name, value) } };

    applyEditorFont(root, "Menlo");
    expect(written.get("--font-family-editor")).toBe(`"Menlo", ${DEFAULT_EDITOR_FONT_STACK}`);
    applyEditorFont(root, null);
    expect(written.get("--font-family-editor")).toBe(DEFAULT_EDITOR_FONT_STACK);
  });
});
