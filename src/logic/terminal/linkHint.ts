// URL の上にいるあいだの札の、ホストとパス以降の分け方(T61b。ADR-025)。
//
// OSC 8 は表示の文字と行き先が違いうる。札は行き先のホスト(スキーム・ホスト・ポート)を切らずに必ず全部見せ、
// 末尾を「…」で切るのはパス以降だけにする(長いサブドメインで本当のドメインを隠されないため)。
// ここは分けるだけで、開いてよいかの判断は Rust(arin_core::web_url)が持つ。

/** 札に出す行き先の 2 つの部分。 */
export interface LinkTargetParts {
  /** 切らずに見せる頭(`https://host:port`)。 */
  readonly origin: string;
  /** 切ってよい残り(パス・クエリ・フラグメント)。 */
  readonly rest: string;
}

const SCHEME = /^[A-Za-z][A-Za-z0-9+.-]*:/u;

/**
 * 行き先をホストまでとパス以降に分ける。`scheme://` の形は authority(最初の `/`・`?`・`#` の手前)までを頭にする。
 * `//` の無い形はスキームまで、スキームの無い文字列は全部を頭にする(どちらも切らない側に倒す)。
 */
export function splitLinkTarget(url: string): LinkTargetParts {
  const scheme = SCHEME.exec(url);
  if (scheme === null) return { origin: url, rest: "" };
  const afterScheme = scheme[0].length;
  if (!url.startsWith("//", afterScheme)) {
    return { origin: url.slice(0, afterScheme), rest: url.slice(afterScheme) };
  }
  const authorityStart = afterScheme + 2;
  const tail = url.slice(authorityStart).search(/[/?#]/u);
  const end = tail === -1 ? url.length : authorityStart + tail;
  return { origin: url.slice(0, end), rest: url.slice(end) };
}
