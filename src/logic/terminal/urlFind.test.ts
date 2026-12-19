import { describe, expect, it } from "vitest";

import { findUrls } from "./urlFind";

const urls = (text: string) => findUrls(text).map((m) => m.url);

describe("findUrls", () => {
  it("http と https の URL を見つけ_位置を返す", () => {
    const text = "see https://example.com/a?b=c now";
    expect(findUrls(text)).toEqual([{ start: 4, end: 29, url: "https://example.com/a?b=c" }]);
    expect(text.slice(4, 29)).toBe("https://example.com/a?b=c");
    expect(urls("http://localhost:3000/ and HTTPS://Example.com")).toEqual([
      "http://localhost:3000/",
      "HTTPS://Example.com",
    ]);
  });

  it("ほかのスキームと_スキームの途中から始まるものは拾わない", () => {
    expect(urls("file:///etc/passwd javascript:alert(1) ftp://a.example")).toEqual([]);
    expect(urls("xhttps://example.com")).toEqual([]);
    expect(urls("https:// only")).toEqual([]);
    expect(urls("https:example.com")).toEqual([]);
  });

  it("末尾の句読点は外す", () => {
    expect(urls("go to https://example.com/a.")).toEqual(["https://example.com/a"]);
    expect(urls("https://example.com/a, then")).toEqual(["https://example.com/a"]);
    expect(urls("is it https://example.com/?")).toEqual(["https://example.com/"]);
    expect(urls("https://example.com/a!;:")).toEqual(["https://example.com/a"]);
    expect(urls("'https://example.com/a'")).toEqual(["https://example.com/a"]);
  });

  it("括弧は対になっていれば残し_外側の閉じ括弧は外す", () => {
    expect(urls("(https://example.com/a)")).toEqual(["https://example.com/a"]);
    expect(urls("see https://en.wikipedia.org/wiki/Foo_(bar)")).toEqual(["https://en.wikipedia.org/wiki/Foo_(bar)"]);
    expect(urls("(see https://en.wikipedia.org/wiki/Foo_(bar))")).toEqual(["https://en.wikipedia.org/wiki/Foo_(bar)"]);
    expect(urls("[https://example.com/x]")).toEqual(["https://example.com/x"]);
    expect(urls("<https://example.com/x>")).toEqual(["https://example.com/x"]);
    expect(urls('"https://example.com/x"')).toEqual(["https://example.com/x"]);
  });

  it("全角の文字の隣でも_URL は ASCII の範囲で切る", () => {
    const text = "詳細はhttps://example.com/docsを見てください。";
    expect(findUrls(text)).toEqual([{ start: 3, end: 27, url: "https://example.com/docs" }]);
    expect(urls("(https://example.com/)。")).toEqual(["https://example.com/"]);
    expect(urls("「https://example.com/a」")).toEqual(["https://example.com/a"]);
    expect(urls("https://example.com/a、https://example.com/b")).toEqual([
      "https://example.com/a",
      "https://example.com/b",
    ]);
  });

  it("空白や制御文字で切る", () => {
    expect(urls("https://a.example/x\thttps://b.example/y")).toEqual(["https://a.example/x", "https://b.example/y"]);
    expect(urls("https://a.example/x\u001b[0m")).toEqual(["https://a.example/x"]);
  });

  it("1 行に複数あってもすべて返し_重ならない", () => {
    const found = findUrls("a https://a.example b https://b.example/c c");
    expect(found.map((m) => m.url)).toEqual(["https://a.example", "https://b.example/c"]);
    expect(found[0]?.end).toBeLessThanOrEqual(found[1]?.start ?? 0);
  });

  it("URL が無ければ空", () => {
    expect(findUrls("")).toEqual([]);
    expect(findUrls("no links here: http only")).toEqual([]);
  });
});
