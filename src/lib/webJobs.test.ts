import { describe, expect, it } from "vitest";
import { EMPTY_CRITERIA } from "./jobSearch";
import {
  formatCost,
  hiringSite,
  readWebJobs,
  splitWebJobs,
  urlKey,
  webSearchCost,
  webSearchLimit,
  webSearchRequest,
} from "./webJobs";

const RESULTS = [
  "https://boards.greenhouse.io/curaleaf/jobs/6849540002",
  "https://jobs.lever.co/medi.ci/0fc2c5dc-aa0f-4e56-949f-f671df9b0cc7",
  "https://utaustin.wd1.myworkdayjobs.com/en-US/UTstaff/job/AUSTIN-TX/Registered-Nurse--RN---Neurosciences_R_00047439",
  "https://communitycare-centralhealth.icims.com/jobs/10890/registered-nurse/job?mobile=false",
  "https://example.com/jobs/1",
];

const answer = (items: unknown[]) => `Here you go:\n\`\`\`json\n${JSON.stringify(items)}\n\`\`\``;

describe("hiringSite", () => {
  it("names the hiring site behind a link", () => {
    expect(hiringSite(RESULTS[2])).toBe("Workday");
    expect(hiringSite(RESULTS[3])).toBe("iCIMS");
    expect(hiringSite("https://job-boards.greenhouse.io/acme/jobs/1")).toBe("Greenhouse");
    expect(hiringSite("https://example.com/jobs/1")).toBeNull();
    expect(hiringSite("javascript:alert(1)")).toBeNull();
  });
});

describe("urlKey", () => {
  it("ignores tracking bits, case, and a trailing slash", () => {
    expect(urlKey("https://www.Example.com/Jobs/1/?utm=x#top")).toBe(urlKey("https://example.com/jobs/1"));
  });
});

describe("readWebJobs", () => {
  it("keeps postings whose links the search returned, using the search's own link", () => {
    const jobs = readWebJobs(
      answer([
        {
          title: "Registered Nurse",
          company: "Community Care",
          location: "Austin, TX",
          remote: false,
          postedAt: "2026-12-10",
          summary: "Clinic nursing.",
          url: "https://communitycare-centralhealth.icims.com/jobs/10890/registered-nurse/job",
        },
      ]),
      RESULTS,
    );
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({
      title: "Registered Nurse",
      company: "Community Care",
      location: "Austin, TX",
      source: "iCIMS",
      url: RESULTS[3],
      postedAt: "2026-12-10T00:00:00.000Z",
      description: "Clinic nursing.",
    });
  });

  it("drops made-up links, links off hiring sites, repeats, and items without a title", () => {
    const jobs = readWebJobs(
      answer([
        { title: "Invented", url: "https://boards.greenhouse.io/acme/jobs/999" },
        { title: "Not a hiring site", url: "https://example.com/jobs/1" },
        { title: "Data Analyst", company: "Curaleaf", url: RESULTS[0] },
        { title: "Data Analyst again", url: `${RESULTS[0]}/` },
        { title: "", url: RESULTS[1] },
        "nonsense",
      ]),
      RESULTS,
    );
    expect(jobs.map((j) => j.title)).toEqual(["Data Analyst"]);
  });

  it("reads remote from the flag or the location, and ignores bad dates", () => {
    const [a, b] = readWebJobs(
      answer([
        { title: "A", url: RESULTS[0], remote: true, postedAt: "last week" },
        { title: "B", url: RESULTS[1], location: "Remote, US" },
      ]),
      RESULTS,
    );
    expect(a.remote).toBe(true);
    expect(a.postedAt).toBe("");
    expect(b.remote).toBe(true);
  });

  it("returns nothing for an answer that isn't a list", () => {
    expect(readWebJobs("Sorry, I couldn't find anything.", RESULTS)).toEqual([]);
    expect(readWebJobs("[not json]", RESULTS)).toEqual([]);
  });
});

describe("splitWebJobs", () => {
  it("turns Greenhouse, Lever, Ashby, and Workday finds into boards named for the company, and keeps the rest", () => {
    const jobs = readWebJobs(
      answer([
        { title: "Data Analyst", company: "Curaleaf", url: RESULTS[0] },
        { title: "Nurse", company: "Medici", url: RESULTS[1] },
        { title: "Nurse", company: "UT Austin", url: RESULTS[2] },
        { title: "Nurse", company: "Community Care", url: RESULTS[3] },
      ]),
      RESULTS,
    );
    const { boards, others } = splitWebJobs(jobs);
    expect(boards).toEqual([
      { ats: "greenhouse", slug: "curaleaf", name: "Curaleaf" },
      { ats: "lever", slug: "medi.ci", name: "Medici" },
      { ats: "workday", slug: "utaustin.wd1/UTstaff", name: "UT Austin" },
    ]);
    expect(others.map((j) => j.source)).toEqual(["iCIMS"]);
  });
});

describe("webSearchRequest", () => {
  it("sends only the search terms, with at most three titles", () => {
    const text = webSearchRequest({
      ...EMPTY_CRITERIA,
      titles: ["Nurse", "RN", "Charge nurse", "Nurse manager"],
      location: "Austin, TX",
      keywords: ["ICU"],
    });
    expect(text).toContain("Job titles: Nurse; RN; Charge nurse");
    expect(text).not.toContain("Nurse manager");
    expect(text).toContain("Location: Austin, TX (remote jobs are fine too)");
    expect(text).toContain("ICU");
    expect(webSearchRequest({ ...EMPTY_CRITERIA, titles: ["x"], remote: "only" })).toContain("Remote jobs only.");
  });

  it("allows one search per title plus a spare", () => {
    expect(webSearchLimit({ ...EMPTY_CRITERIA, titles: ["a"] })).toBe(2);
    expect(webSearchLimit({ ...EMPTY_CRITERIA, titles: ["a", "b", "c", "d", "e"] })).toBe(4);
  });
});

describe("cost", () => {
  it("adds token prices and a cent per search", () => {
    // Haiku: 40k in, 2k out, 3 searches = 0.004 + 0.001 + 0.03
    expect(webSearchCost("claude-haiku-5-5", { inputTokens: 40_000, outputTokens: 2_000, searches: 3 })).toBeCloseTo(0.035);
    expect(webSearchCost("claude-sonnet-5-5", { inputTokens: 40_000, outputTokens: 2_000, searches: 3 })).toBeCloseTo(0.13);
    expect(webSearchCost("some-new-model", { inputTokens: 1, outputTokens: 1, searches: 1 })).toBeNull();
  });

  it("formats cents", () => {
    expect(formatCost(0.004)).toBe("under 1 cent");
    expect(formatCost(0.035)).toBe("4 cents");
    expect(formatCost(0.01)).toBe("1 cent");
    expect(formatCost(1.234)).toBe("$1.23");
  });
});
