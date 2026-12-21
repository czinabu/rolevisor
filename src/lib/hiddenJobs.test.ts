import { describe, expect, it } from "vitest";
import { EMPTY_HIDDEN, hiddenList, hideJob, unhideJob } from "./hiddenJobs";

const job = (id: string) => ({ id, title: `Title ${id}`, company: "Acme" });

describe("hiddenJobs", () => {
  it("hides and restores a job", () => {
    const one = hideJob(EMPTY_HIDDEN, job("a"), 1);
    expect(Object.keys(one.hidden)).toEqual(["a"]);
    expect(Object.keys(unhideJob(one, "a").hidden)).toEqual([]);
  });

  it("lists the most recently hidden first", () => {
    const s = hideJob(hideJob(EMPTY_HIDDEN, job("a"), 1), job("b"), 2);
    expect(hiddenList(s).map((j) => j.id)).toEqual(["b", "a"]);
  });

  it("keeps only the newest 500", () => {
    let s = EMPTY_HIDDEN;
    for (let i = 0; i < 510; i++) s = hideJob(s, job(`j${i}`), i);
    expect(Object.keys(s.hidden)).toHaveLength(500);
    expect(s.hidden.j509).toBeDefined();
    expect(s.hidden.j0).toBeUndefined();
  });
});
