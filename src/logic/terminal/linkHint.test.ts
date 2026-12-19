import { describe, expect, it } from "vitest";

import { splitLinkTarget } from "./linkHint";

describe("リンクの札のホストとパスの分け方(ADR-025)", () => {
  it("スキームとホストとポートを頭に、パス以降を残りに分ける", () => {
    expect(splitLinkTarget("https://example.com:8443/a?b=c#d")).toEqual({
      origin: "https://example.com:8443",
      rest: "/a?b=c#d",
    });
    expect(splitLinkTarget("http://[::1]:8080/x")).toEqual({ origin: "http://[::1]:8080", rest: "/x" });
  });

  it("パスが無ければ残りは空、クエリやフラグメントだけでも分ける", () => {
    expect(splitLinkTarget("https://example.com")).toEqual({ origin: "https://example.com", rest: "" });
    expect(splitLinkTarget("https://example.com?q=1")).toEqual({ origin: "https://example.com", rest: "?q=1" });
    expect(splitLinkTarget("https://example.com#top")).toEqual({ origin: "https://example.com", rest: "#top" });
  });

  it("長いサブドメインで偽装したホストも頭に全部入る(切られる側に入らない)", () => {
    const host = `github.com.${"a".repeat(60)}.evil.com`;
    const { origin, rest } = splitLinkTarget(`https://${host}/login`);
    expect(origin).toBe(`https://${host}`);
    expect(rest).toBe("/login");
  });

  it("ユーザー名を含む形も @ の先までホスト側に入れる", () => {
    expect(splitLinkTarget("https://github.com@evil.com/x")).toEqual({
      origin: "https://github.com@evil.com",
      rest: "/x",
    });
  });

  it("// の無い形はスキームまでを頭にする", () => {
    expect(splitLinkTarget("mailto:a@example.com")).toEqual({ origin: "mailto:", rest: "a@example.com" });
    expect(splitLinkTarget("file:///etc/passwd")).toEqual({ origin: "file://", rest: "/etc/passwd" });
  });

  it("スキームが無い文字列は全部を頭にする(切らない)", () => {
    expect(splitLinkTarget("example.com/a")).toEqual({ origin: "example.com/a", rest: "" });
  });
});
