import { describe, expect, it } from "vitest";
import { buildSharePage, parseShareQuery } from "./sharePage";

describe("parseShareQuery", () => {
  it("accepts 0..100 whole numbers", () => {
    expect(parseShareQuery({ i: "0" })).toEqual({ index: 0, place: "" });
    expect(parseShareQuery({ i: "100", p: "Brno" })).toEqual({ index: 100, place: "Brno" });
  });
  it("rejects everything else", () => {
    for (const i of ["101", "-1", "4.5", "abc", "", "1e2", undefined, ["1", "2"]]) {
      expect(parseShareQuery({ i })).toBeNull();
    }
  });
  it("strips control characters and angle brackets, caps the place at 60", () => {
    expect(parseShareQuery({ i: "5", p: "<b>Pra\nha</b>" })?.place).toBe("bPraha/b");
    expect(parseShareQuery({ i: "5", p: "x".repeat(200) })?.place).toHaveLength(60);
  });
});

describe("buildSharePage", () => {
  it("points og:image at the card for that index and escapes the place", () => {
    const html = buildSharePage({ index: 42, place: 'a"b&c' });
    expect(html).toContain('property="og:image" content="https://hriboradar.app/share/42.png"');
    expect(html).toContain("a&quot;b&amp;c");
    expect(html).not.toContain('a"b&c');
  });
});
