// 色のコントラスト比(WCAG 2)。純粋な関数。プロジェクト色(src/ui/design/palette.ts)とターミナルの配色(terminalPalette.ts)の
// 読みやすさの確かめに使う。

/** `#rrggbb` の相対輝度(WCAG 2)。`#rrggbbaa` の透明度は見ない。 */
function relativeLuminance(hex: string): number {
  const channel = (offset: number) => {
    const value = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

/** 2 色のコントラスト比(WCAG 2。1〜21)。 */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}
