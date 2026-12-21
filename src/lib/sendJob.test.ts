import { describe, expect, it } from "vitest";
import { bookmarkletCode, parseSentJob, SEND_PREFIX } from "./sendJob";

describe("sendJob", () => {
  it("reads what the bookmarklet sends", () => {
    const hash = SEND_PREFIX + encodeURIComponent(JSON.stringify({ l: "https://x.com/j/1", t: "Dev at X", x: " About the role\n- Build things " }));
    expect(parseSentJob(hash)).toEqual({ link: "https://x.com/j/1", title: "Dev at X", text: "About the role\n- Build things" });
  });
  it("ignores other hashes, empty pages, and junk", () => {
    expect(parseSentJob("#other")).toBeNull();
    expect(parseSentJob(SEND_PREFIX + "%7Bnope")).toBeNull();
    expect(parseSentJob(SEND_PREFIX + encodeURIComponent(JSON.stringify({ l: "a", x: "  " })))).toBeNull();
  });
  it("makes one-line javascript code that opens the Tailor page", () => {
    const code = bookmarkletCode("https://rolevisor.app");
    expect(code.startsWith("javascript:")).toBe(true);
    expect(code).not.toContain("\n");
    expect(code).toContain("https://rolevisor.app");
    expect(() => new Function(code.slice("javascript:".length))).not.toThrow();
  });
});
