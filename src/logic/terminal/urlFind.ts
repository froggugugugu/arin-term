// ターミナルの文字列から http・https の URL を見つける(T61b。ADR-025)。純粋な関数。
//
// - スキームは http・https だけ(大文字・小文字は問わない)。前が英数字ならスキームの途中とみなして拾わない
// - URL の文字は ASCII の表示できる文字だけ。空白・制御文字・ASCII でない文字(全角の文字や句読点)で切る
// - 引用符・山括弧(`"'<>`)とバッククォートでも切る(囲みとして使われることが多い)
// - 末尾の句読点(`.,;:!?`)は外す。閉じ括弧(`)]}`)は、URL の中で対になっていなければ外す
// - ホストの 1 文字目が無いもの(`https://` だけ)は拾わない
// 開いてよいかの検査は Rust(arin_core::web_url)がする。ここは見つけるだけ。

/** 見つけた URL。start・end は文字列の位置(UTF-16 の単位。end は含まない)。 */
export interface UrlMatch {
  readonly start: number;
  readonly end: number;
  readonly url: string;
}

const START = /https?:\/\//giu;
/** URL に入れる文字(ASCII の表示できる文字から、空白・引用符・山括弧・バッククォートを除く)。 */
const URL_CHAR = /[!#-&(-;=?-_a-~]/u;
const TRAILING_PUNCTUATION = new Set([".", ",", ";", ":", "!", "?"]);
const PAIRS: Readonly<Record<string, string>> = { ")": "(", "]": "[", "}": "{" };

const isWordChar = (c: string | undefined) => c !== undefined && /[A-Za-z0-9]/u.test(c);

const count = (text: string, c: string) => text.split(c).length - 1;

/** 末尾の句読点と、対になっていない閉じ括弧を外す。 */
function trimEnd(candidate: string): string {
  let url = candidate;
  for (;;) {
    const last = url.at(-1);
    if (last === undefined) return url;
    if (TRAILING_PUNCTUATION.has(last)) {
      url = url.slice(0, -1);
      continue;
    }
    const open = PAIRS[last];
    if (open !== undefined && count(url, last) > count(url, open)) {
      url = url.slice(0, -1);
      continue;
    }
    return url;
  }
}

/** text の中の http・https の URL を、前から順に返す。 */
export function findUrls(text: string): UrlMatch[] {
  const found: UrlMatch[] = [];
  let from = 0;
  for (const m of text.matchAll(START)) {
    const start = m.index;
    if (start < from || isWordChar(text[start - 1])) continue;
    let end = start + m[0].length;
    while (end < text.length && URL_CHAR.test(text[end] ?? "")) end += 1;
    const url = trimEnd(text.slice(start, end));
    // ホストの 1 文字目が無い(`https://` の直後で切れた・`https:///`)
    const host = url.slice(m[0].length);
    if (host === "" || host.startsWith("/")) continue;
    found.push({ start, end: start + url.length, url });
    from = start + url.length;
  }
  return found;
}
