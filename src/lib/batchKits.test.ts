import { describe, expect, it } from "vitest";
import { adviceText, companyOf, groupByCompany, jobFolders, runPool, type BatchItem } from "./batchKits";
import { EXAMPLE_INPUTS, EXAMPLE_LETTER, EXAMPLE_SUGGESTIONS, EXAMPLE_TAILORED } from "./example";
import type { JobListing } from "./jobSearch";

function job(id: string, company: string, title = "Data Analyst"): JobListing {
  return {
    id,
    title,
    company,
    location: "Remote",
    remote: true,
    url: `https://example.com/${id}`,
    postedAt: "",
    source: "Greenhouse",
    description: EXAMPLE_INPUTS.jobPosting,
    matchedKeywords: [],
  };
}

const kit = { result: EXAMPLE_TAILORED, letter: EXAMPLE_LETTER, suggestions: EXAMPLE_SUGGESTIONS, problems: [] };
const done = (j: JobListing): BatchItem => ({ job: j, status: "done", kit });

describe("companyOf", () => {
  it("uses the listing's company", () => {
    expect(companyOf(job("1", "Acme"))).toBe("Acme");
  });

  it("falls back to the posting, then a plain label", () => {
    expect(companyOf({ company: "", title: "Barista", description: "Company: Bean & Leaf\nMake coffee." })).toBe(
      "Bean & Leaf",
    );
    expect(companyOf({ company: " ", title: "barista", description: "make coffee" })).toBe("Other jobs");
  });
});

describe("groupByCompany", () => {
  it("puts jobs at the same company together, in the order picked, and skips unfinished ones", () => {
    const groups = groupByCompany([
      done(job("1", "Acme")),
      done(job("2", "Globex")),
      { job: job("3", "Initech"), status: "failed", error: "No" },
      done(job("4", "Acme, Inc.", "BI Analyst")),
      { job: job("5", "Acme"), status: "working" },
    ]);
    expect(groups.map((g) => [g.company, g.items.map((i) => i.job.id)])).toEqual([
      ["Acme", ["1", "4"]],
      ["Globex", ["2"]],
    ]);
  });
});

describe("jobFolders", () => {
  it("uses no folder for a single job", () => {
    expect(jobFolders([{ title: "Data Analyst" }])).toEqual([""]);
  });

  it("names one folder per title and numbers repeats", () => {
    expect(jobFolders([{ title: "Data Analyst" }, { title: "BI Analyst" }, { title: "Data Analyst" }])).toEqual([
      "data-analyst",
      "bi-analyst",
      "data-analyst-2",
    ]);
  });
});

describe("adviceText", () => {
  const text = adviceText(job("1", "Brightline Grocers"), kit, EXAMPLE_INPUTS.resume, EXAMPLE_INPUTS.background);

  it("leads with the job and where to apply", () => {
    expect(text.split("\n").slice(0, 3)).toEqual([
      "Data Analyst at Brightline Grocers",
      "Location: Remote",
      "Apply here: https://example.com/1",
    ]);
  });

  it("has the scores, first steps, letter notes, and changes", () => {
    expect(text).toMatch(/Fit score: \d+\/100/);
    expect(text).toMatch(/Keyword match: \d+ before tailoring, \d+ after/);
    expect(text).toContain("Do these first\n1. ");
    expect(text).toContain(EXAMPLE_LETTER.notes[0]);
    expect(text).toContain(EXAMPLE_TAILORED.changes[0].change);
  });

  it("lists what couldn't be made", () => {
    const partial = adviceText(job("1", "Acme"), { result: EXAMPLE_TAILORED, problems: ["The letter failed."] }, "", {
      targetRole: "",
      experience: "",
      skills: "",
      notes: "",
    });
    expect(partial).toContain("What couldn't be made\n- The letter failed.");
    expect(partial).not.toContain("Do these first");
  });
});

describe("runPool", () => {
  it("runs every item, never more than the limit at once", async () => {
    let running = 0;
    let most = 0;
    const seen: number[] = [];
    await runPool([1, 2, 3, 4, 5], 2, async (n) => {
      running++;
      most = Math.max(most, running);
      await new Promise((r) => setTimeout(r, 5));
      seen.push(n);
      running--;
    });
    expect(seen.sort()).toEqual([1, 2, 3, 4, 5]);
    expect(most).toBe(2);
  });

  it("starts nothing new once stopped", async () => {
    const seen: number[] = [];
    await runPool([1, 2, 3], 1, async (n) => void seen.push(n), () => seen.length >= 2);
    expect(seen).toEqual([1, 2]);
  });
});
