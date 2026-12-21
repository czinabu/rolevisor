import { afterEach, describe, expect, it, vi } from "vitest";
import {
  EMPTY_CRITERIA,
  boardFromLink,
  cleanBoards,
  rankFoundBoards,
  readRecruitee,
  readSmartRecruiters,
  readWorkable,
  readWorkday,
  slugGuesses,
  smartRecruitersDetails,
  workdayDetails,
  workdayPostedOn,
} from "./jobSearch";

vi.mock("server-only", () => ({}));
const { searchJobs } = await import("./fetchJobFeeds");
const { findBoards } = await import("./findBoard");

const NOW = new Date("2026-12-01T12:00:00Z");

describe("boardFromLink for more systems", () => {
  it("reads Workday links, keeping the site's case", () => {
    const want = { ats: "workday", slug: "nvidia.wd5/NVIDIAExternalCareerSite", name: "Nvidia" };
    expect(boardFromLink("https://nvidia.wd5.myworkdayjobs.com/en-US/NVIDIAExternalCareerSite/job/US-CA-Santa-Clara/Engineer_JR123")).toEqual(want);
    expect(boardFromLink("nvidia.wd5.myworkdayjobs.com/NVIDIAExternalCareerSite")).toEqual(want);
    expect(boardFromLink("https://nvidia.wd5.myworkdayjobs.com/wday/cxs/nvidia/NVIDIAExternalCareerSite/jobs")).toEqual(want);
    expect(boardFromLink("https://wd1.myworkdaysite.com/en-US/recruiting/acme/Careers/job/x")).toEqual({
      ats: "workday",
      slug: "acme.wd1/Careers",
      name: "Acme",
    });
    expect(boardFromLink("https://nvidia.wd5.myworkdayjobs.com/")).toBeNull();
  });

  it("reads SmartRecruiters, Recruitee, and Workable links", () => {
    expect(boardFromLink("https://jobs.smartrecruiters.com/Visa/744000012345-analyst")).toEqual({ ats: "smartrecruiters", slug: "Visa", name: "Visa" });
    expect(boardFromLink("careers.smartrecruiters.com/BoschGroup")).toMatchObject({ ats: "smartrecruiters", slug: "BoschGroup" });
    expect(boardFromLink("https://vandebron.recruitee.com/o/analyst")).toMatchObject({ ats: "recruitee", slug: "vandebron" });
    expect(boardFromLink("https://apply.workable.com/acme-co/j/ABC123/")).toMatchObject({ ats: "workable", slug: "acme-co" });
    expect(boardFromLink("apply.workable.com/j/ABC123")).toBeNull();
    expect(boardFromLink("workable:acme")).toMatchObject({ ats: "workable", slug: "acme" });
    expect(boardFromLink("workday:acme.wd3/External")).toMatchObject({ ats: "workday", slug: "acme.wd3/External" });
  });

  it("refuses Workday and Recruitee names that would change the host", () => {
    expect(cleanBoards([{ ats: "workday", slug: "evil.com/x" }, { ats: "recruitee", slug: "a.b" }, { ats: "toString", slug: "x" }])).toEqual([]);
    expect(cleanBoards([{ ats: "workday", slug: "acme.wd3/External", name: "Acme" }])).toEqual([
      { ats: "workday", slug: "acme.wd3/External", name: "Acme" },
    ]);
  });
});

describe("readers for more systems", () => {
  const wd = { ats: "workday" as const, slug: "acme.wd3/External", name: "Acme" };

  it("turns Workday's relative dates into dates", () => {
    expect(workdayPostedOn("Posted Today", NOW)).toBe("2026-12-01T12:00:00.000Z");
    expect(workdayPostedOn("Posted Yesterday", NOW)).toBe("2026-11-30T12:00:00.000Z");
    expect(workdayPostedOn("Posted 30+ Days Ago", NOW)).toBe("2026-11-01T12:00:00.000Z");
    expect(workdayPostedOn("", NOW)).toBe("");
  });

  it("reads a Workday list and fills in a job's details", () => {
    const [job] = readWorkday(
      { total: 1, jobPostings: [{ title: "Nurse", externalPath: "/job/Boston/Nurse_R1", locationsText: "2 Locations", postedOn: "Posted 3 Days Ago", bulletFields: ["R1"] }] },
      wd,
      NOW,
    );
    expect(job).toMatchObject({
      id: "workday:acme.wd3/external:R1",
      url: "https://acme.wd3.myworkdayjobs.com/External/job/Boston/Nurse_R1",
      source: "Workday",
      postedAt: "2026-11-28T12:00:00.000Z",
    });
    const full = workdayDetails(job, {
      jobPostingInfo: { jobDescription: "<p>Care for <b>patients</b>.</p>", location: "Boston, MA", startDate: "2026-11-27", remoteType: "Hybrid" },
    });
    expect(full.description).toContain("Care for patients");
    expect(full.location).toBe("Boston, MA");
    expect(full.postedAt).toBe("2026-11-27T00:00:00.000Z");
  });

  it("reads SmartRecruiters", () => {
    const [job] = readSmartRecruiters(
      {
        totalFound: 1,
        content: [{ id: "744", name: "Store Manager", releasedDate: "2026-11-20T10:00:00.000Z", company: { name: "Visa Inc." }, location: { city: "Austin", region: "TX", country: "us", remote: false } }],
      },
      { ats: "smartrecruiters", slug: "Visa", name: "Visa" },
    );
    expect(job).toMatchObject({ id: "smartrecruiters:visa:744", company: "Visa Inc.", location: "Austin, TX, US", url: "https://jobs.smartrecruiters.com/Visa/744" });
    const full = smartRecruitersDetails(job, { jobAd: { sections: { jobDescription: { title: "The job", text: "<p>Lead the store.</p>" } } } });
    expect(full.description).toContain("Lead the store.");
  });

  it("reads Recruitee", () => {
    const [job] = readRecruitee(
      {
        offers: [
          { id: 9, title: "Analyst", slug: "analyst", status: "published", city: "Amsterdam", country: "Netherlands", remote: true, published_at: "2026-08-14 08:23:10 UTC", careers_url: "https://jobs.acme.nl/o/analyst", description: "<p>Numbers.</p>", requirements: "<ul><li>SQL</li></ul>" },
          { id: 10, title: "Old", slug: "old", status: "closed", careers_url: "https://jobs.acme.nl/o/old" },
        ],
      },
      { ats: "recruitee", slug: "acme", name: "Acme" },
    );
    expect(job).toMatchObject({ id: "recruitee:acme:9", remote: true, location: "Amsterdam, Netherlands · Remote", postedAt: "2026-08-14T08:23:10.000Z" });
    expect(job.description).toContain("SQL");
  });

  it("reads Workable", () => {
    const jobs = readWorkable(
      {
        name: "Acme Co",
        jobs: [{ title: "Line Cook", shortcode: "AB12", url: "https://apply.workable.com/j/AB12", published_on: "2026-11-29", telecommuting: false, city: "Denver", state: "Colorado", country: "United States", description: "<p>Cook.</p>" }],
      },
      { ats: "workable", slug: "acme", name: "Acme" },
    );
    expect(jobs[0]).toMatchObject({ id: "workable:acme:AB12", company: "Acme Co", location: "Denver, Colorado, United States", remote: false, description: "Cook." });
  });
});

describe("finding a board by name", () => {
  it("guesses likely board names", () => {
    expect(slugGuesses("Acme Labs, Inc.")).toEqual(["acmelabs", "acme-labs", "AcmeLabs", "acme"]);
    expect(slugGuesses("Stripe")).toEqual(["stripe", "Stripe"]);
    expect(slugGuesses("Ben & Jerry's")).toEqual(["benandjerrys", "ben-and-jerry-s", "BenAndJerryS", "ben"]);
    expect(slugGuesses("  ")).toEqual([]);
  });

  it("ranks boards named like the company first", () => {
    const ranked = rankFoundBoards("Acme", [
      { ats: "lever", slug: "acme", name: "Other Thing", jobs: 50 },
      { ats: "greenhouse", slug: "acme", name: "Acme", jobs: 3 },
    ]);
    expect(ranked.map((b) => b.ats)).toEqual(["greenhouse", "lever"]);
  });
});

afterEach(() => vi.unstubAllGlobals());

describe("server side", () => {
  it("lists Workday jobs, then fetches details only for the ones that fit", async () => {
    const fetch = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "https://acme.wd3.myworkdayjobs.com/wday/cxs/acme/External/jobs") {
        expect(init?.method).toBe("POST");
        return Response.json({
          total: 2,
          jobPostings: [
            { title: "Registered Nurse", externalPath: "/job/Boston/RN_R1", locationsText: "Boston, MA", postedOn: "Posted Today", bulletFields: ["R1"] },
            { title: "Accountant", externalPath: "/job/Boston/Acct_R2", locationsText: "Boston, MA", postedOn: "Posted Today", bulletFields: ["R2"] },
          ],
        });
      }
      if (url === "https://acme.wd3.myworkdayjobs.com/wday/cxs/acme/External/job/Boston/RN_R1") {
        return Response.json({ jobPostingInfo: { jobDescription: "<p>ICU experience</p>" } });
      }
      return new Response("nope", { status: 404 });
    });
    vi.stubGlobal("fetch", fetch);
    const result = await searchJobs(
      {
        criteria: { ...EMPTY_CRITERIA, titles: ["nurse"], keywords: ["ICU"], maxAgeDays: 0 },
        boards: [{ ats: "workday", slug: "acme.wd3/External", name: "Acme" }],
        feeds: [],
      },
      NOW,
    );
    expect(result.jobs.map((j) => j.title)).toEqual(["Registered Nurse"]);
    expect(result.jobs[0].matchedKeywords).toEqual(["ICU"]);
    expect(result.sources).toEqual([{ name: "Acme (Workday)", ok: true, total: 2 }]);
    expect(fetch.mock.calls.map((c) => String(c[0]))).not.toContain("https://acme.wd3.myworkdayjobs.com/wday/cxs/acme/External/job/Boston/Acct_R2");
  });

  it("finds a company's boards by name", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.startsWith("https://boards-api.greenhouse.io/v1/boards/acmelabs/jobs")) {
          return Response.json({ jobs: [{ id: 1, company_name: "Acme Labs" }, { id: 2, company_name: "Acme Labs" }] });
        }
        // A first-word guess on a board that doesn't say whose it is: left out.
        if (url === "https://api.lever.co/v0/postings/acme?mode=json") return Response.json([{ id: "x" }]);
        if (url === "https://apply.workable.com/api/v1/widget/accounts/acme-labs") return Response.json({ name: "Acme Labs", jobs: [] });
        return new Response("nope", { status: 404 });
      }),
    );
    expect(await findBoards("Acme Labs")).toEqual([{ ats: "greenhouse", slug: "acmelabs", name: "Acme Labs", jobs: 2 }]);
  });
});
