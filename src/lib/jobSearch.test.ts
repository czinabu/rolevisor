import { describe, expect, it } from "vitest";
import {
  EMPTY_CRITERIA,
  boardFromLink,
  cleanBoards,
  cleanCriteria,
  dedupeKey,
  expandTitles,
  filterJobs,
  isUndated,
  parseSalary,
  readAdzuna,
  readArbeitnow,
  titleVariants,
  readAshby,
  readGreenhouse,
  readHimalayas,
  readJobicy,
  readLever,
  readRemoteOk,
  readRemotive,
  readTheMuse,
  readUsaJobs,
  splitTerms,
  titleMatches,
  type JobListing,
  type SearchCriteria,
} from "./jobSearch";

const NOW = new Date("2026-12-01T12:00:00Z");

function job(patch: Partial<JobListing>): JobListing {
  return {
    id: "x:1",
    title: "Data Analyst",
    company: "Acme",
    location: "Chicago, IL",
    remote: false,
    url: "https://example.com/jobs/1",
    postedAt: "2026-11-25T00:00:00.000Z",
    source: "Greenhouse",
    description: "Use SQL and Tableau.",
    matchedKeywords: [],
    ...patch,
  };
}

const criteria = (patch: Partial<SearchCriteria>): SearchCriteria => ({ ...EMPTY_CRITERIA, ...patch });

describe("readers", () => {
  it("reads a Greenhouse board", () => {
    const jobs = readGreenhouse(
      {
        jobs: [
          {
            id: 123,
            title: "Data Analyst",
            absolute_url: "https://boards.greenhouse.io/acme/jobs/123",
            location: { name: "Remote - US" },
            first_published: "2026-11-20T10:00:00-05:00",
            content: "&lt;p&gt;Use &lt;b&gt;SQL&lt;/b&gt;.&lt;/p&gt;",
          },
          { id: 5, title: "No link" },
        ],
      },
      { ats: "greenhouse", slug: "acme", name: "Acme" },
    );
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({ id: "greenhouse:acme:123", company: "Acme", remote: true, description: "Use SQL ." });
    expect(jobs[0].postedAt).toBe("2026-11-20T15:00:00.000Z");
  });

  it("reads a Lever board", () => {
    const [j] = readLever(
      [
        {
          id: "abc",
          text: "Analyst",
          hostedUrl: "https://jobs.lever.co/acme/abc",
          createdAt: 1764000000000,
          workplaceType: "remote",
          categories: { location: "New York", allLocations: ["New York", "Austin"] },
          descriptionPlain: "About the job",
          lists: [{ text: "You have", content: "<li>SQL</li>" }],
        },
      ],
      { ats: "lever", slug: "acme", name: "Acme" },
    );
    expect(j).toMatchObject({ id: "lever:acme:abc", location: "New York; Austin", remote: true });
    expect(j.description).toContain("You have\n- SQL");
  });

  it("reads an Ashby board and skips unlisted jobs", () => {
    const jobs = readAshby(
      {
        jobs: [
          { id: "1", title: "Analyst", jobUrl: "https://jobs.ashbyhq.com/acme/1", location: "Denver", isRemote: false, descriptionPlain: "Hi" },
          { id: "2", title: "Hidden", jobUrl: "https://jobs.ashbyhq.com/acme/2", isListed: false },
        ],
      },
      { ats: "ashby", slug: "acme", name: "Acme" },
    );
    expect(jobs.map((j) => j.title)).toEqual(["Analyst"]);
  });

  it("reads the remote feeds as remote", () => {
    const [r] = readRemotive({
      jobs: [{ id: 9, title: "Analyst", company_name: "Co", url: "https://remotive.com/x", candidate_required_location: "USA", description: "<p>Hi</p>" }],
    });
    expect(r).toMatchObject({ id: "remotive:9", remote: true, location: "Remote · USA" });
    const [j] = readJobicy({ jobs: [{ id: 4, jobTitle: "Analyst &amp; Writer", companyName: "Co", url: "https://jobicy.com/x", jobGeo: "Anywhere" }] });
    expect(j).toMatchObject({ id: "jobicy:4", title: "Analyst & Writer", remote: true });
  });

  it("reads Arbeitnow, Himalayas, Remote OK and The Muse", () => {
    const [a] = readArbeitnow({ data: [{ slug: "s", title: "Nurse", company_name: "Klinik", location: "Berlin", remote: false, url: "https://www.arbeitnow.com/jobs/s", created_at: 1764590000, description: "<p>Hi</p>" }] });
    expect(a).toMatchObject({ id: "arbeitnow:s", remote: false, location: "Berlin", description: "Hi" });
    expect(a.postedAt).toMatch(/^2025-12-01/);
    const [h] = readHimalayas({ jobs: [{ guid: "g", title: "Dev", companyName: "Co", applicationLink: "https://himalayas.app/x", locationRestrictions: ["Canada"], pubDate: 1764590000 }] });
    expect(h).toMatchObject({ id: "himalayas:g", remote: true, location: "Remote · Canada" });
    const ok = readRemoteOk([{ legal: "terms" }, { id: "1", position: "Dev", company: "Co", url: "https://remoteok.com/x", date: "2026-11-30T00:00:00Z" }]);
    expect(ok).toHaveLength(1);
    expect(ok[0]).toMatchObject({ id: "remoteok:1", remote: true, source: "Remote OK" });
    const [m] = readTheMuse({ results: [{ id: 3, name: "Teacher", company: { name: "School" }, locations: [{ name: "Austin, TX" }], refs: { landing_page: "https://www.themuse.com/jobs/x" }, publication_date: "2026-11-30T00:00:00Z", contents: "<p>Teach</p>" }] });
    expect(m).toMatchObject({ id: "themuse:3", company: "School", location: "Austin, TX", remote: false });
  });

  it("reads Adzuna and USAJOBS", () => {
    const [a] = readAdzuna({ results: [{ id: "7", title: "Barista", company: { display_name: "Cafe" }, location: { display_name: "Austin, Texas" }, redirect_url: "https://www.adzuna.com/land/7", created: "2026-12-01T00:00:00Z", description: "Make coffee" }] });
    expect(a).toMatchObject({ id: "adzuna:7", company: "Cafe", location: "Austin, Texas", remote: false });
    const [u] = readUsaJobs({ SearchResult: { SearchResultItems: [{ MatchedObjectId: "99", MatchedObjectDescriptor: { PositionTitle: "Park Ranger", OrganizationName: "NPS", PositionLocationDisplay: "Denver, Colorado", PositionURI: "https://www.usajobs.gov/job/99", PublicationStartDate: "2026-12-01", UserArea: { Details: { JobSummary: "Guide visitors" } } } }] } });
    expect(u).toMatchObject({ id: "usajobs:99", title: "Park Ranger", company: "NPS", description: "Guide visitors" });
    expect([readAdzuna(null), readUsaJobs({})]).toEqual([[], []]);
  });

  it("returns nothing for answers that aren't job lists", () => {
    const b = { ats: "greenhouse" as const, slug: "a", name: "A" };
    expect(readGreenhouse(null, b)).toEqual([]);
    expect(readLever({ error: "x" }, b)).toEqual([]);
    expect(readRemotive("oops")).toEqual([]);
    expect([readArbeitnow(1), readHimalayas(null), readRemoteOk({}), readTheMuse("x")]).toEqual([[], [], [], []]);
  });
});

describe("boardFromLink", () => {
  it("finds the board in careers links", () => {
    expect(boardFromLink("https://boards.greenhouse.io/acme/jobs/123")).toEqual({ ats: "greenhouse", slug: "acme", name: "Acme" });
    expect(boardFromLink("job-boards.greenhouse.io/acme-corp")).toMatchObject({ ats: "greenhouse", slug: "acme-corp", name: "Acme Corp" });
    expect(boardFromLink("https://boards.greenhouse.io/embed/job_board?for=acme")).toMatchObject({ slug: "acme" });
    expect(boardFromLink("jobs.lever.co/Acme/abc-123/apply")).toMatchObject({ ats: "lever", slug: "acme" });
    expect(boardFromLink("https://jobs.ashbyhq.com/acme")).toMatchObject({ ats: "ashby", slug: "acme" });
    expect(boardFromLink("lever:acme")).toMatchObject({ ats: "lever", slug: "acme" });
  });

  it("turns down other links", () => {
    expect(boardFromLink("https://www.linkedin.com/jobs/view/123")).toBeNull();
    expect(boardFromLink("https://jobs.lever.co/")).toBeNull();
    expect(boardFromLink("not a link")).toBeNull();
  });
});

describe("matching", () => {
  it("matches titles by their words in any order", () => {
    expect(titleMatches("Senior Data Analyst", "data analyst")).toBe(true);
    expect(titleMatches("Analyst, Data Platform", "Data Analyst")).toBe(true);
    expect(titleMatches("Software Engineering Manager", "software engineer")).toBe(true);
    expect(titleMatches("Data Engineer", "data analyst")).toBe(false);
    expect(titleMatches("Metadata Analyst", "data analyst")).toBe(false);
  });

  it("filters by title, place, exclusions, age, and keywords", () => {
    const jobs = [
      job({ id: "a" }),
      job({ id: "b", title: "Senior Data Analyst" }),
      job({ id: "c", location: "Remote - US", remote: true, title: "Data Analyst II", company: "Beta" }),
      job({ id: "d", location: "Austin, TX", company: "Gamma" }),
      job({ id: "e", postedAt: "2026-08-01T00:00:00Z", company: "Old" }),
      job({ id: "f", title: "Office Manager" }),
    ];
    const ids = (c: Partial<SearchCriteria>) => filterJobs(jobs, criteria({ titles: ["data analyst"], ...c }), NOW).map((j) => j.id);
    expect(ids({ location: "Chicago, IL", exclude: ["senior"] }).sort()).toEqual(["a", "c"]);
    expect(ids({ location: "Chicago", remote: "exclude", exclude: ["senior"] })).toEqual(["a"]);
    expect(ids({ remote: "only" })).toEqual(["c"]);
    expect(ids({ maxAgeDays: 0 })).toContain("e");
    expect(ids({})).not.toContain("e");
    expect(ids({ keywords: ["python"] })).toEqual([]);
  });

  it("ranks keyword matches first and drops the same job from two sources", () => {
    const jobs = [
      job({ id: "a", description: "Excel" }),
      job({ id: "b", company: "Other", description: "SQL and Excel" }),
      job({ id: "c", source: "Remotive", company: "ACME" , description: "Excel"}),
    ];
    const out = filterJobs(jobs, criteria({ keywords: ["SQL", "Excel"] }), NOW);
    expect(out.map((j) => j.id)).toEqual(["b", "a"]);
    expect(out[0].matchedKeywords).toEqual(["SQL", "Excel"]);
  });
});

describe("cleaning input", () => {
  it("splits terms without blanks or repeats", () => {
    expect(splitTerms("Data analyst, data Analyst,\n BI   analyst ,,")).toEqual(["Data analyst", "BI analyst"]);
  });

  it("keeps only well-formed criteria and boards", () => {
    expect(cleanCriteria({ titles: ["a", 5, ""], remote: "maybe", maxAgeDays: -3 })).toEqual({ ...EMPTY_CRITERIA, titles: ["a", "5"] });
    expect(
      cleanBoards([
        { ats: "lever", slug: "Acme" },
        { ats: "lever", slug: "acme" },
        { ats: "workday", slug: "x" },
        { ats: "ashby", slug: "../etc" },
      ]),
    ).toEqual([{ ats: "lever", slug: "acme", name: "Acme" }]);
  });
  it("reads stated pay ranges as dollars a year", () => {
    expect(parseSalary("Pay: $120,000 - $150,000 USD")).toEqual({ min: 120000, max: 150000 });
    expect(parseSalary("$95k to $120k")).toEqual({ min: 95000, max: 120000 });
    expect(parseSalary("$45 - $60 per hour")).toEqual({ min: 93600, max: 124800 });
    expect(parseSalary("We raised $50 - $100 million")).toBeNull();
    expect(parseSalary("No pay listed")).toBeNull();
  });

  it("filters by minimum pay and can require pay", () => {
    const jobs = [
      job({ id: "hi", salaryMin: 120000, salaryMax: 150000 }),
      job({ id: "lo", company: "B", salaryMin: 50000, salaryMax: 70000 }),
      job({ id: "none", company: "C" }),
    ];
    const ids = (c: Partial<SearchCriteria>) => filterJobs(jobs, criteria(c), NOW).map((j) => j.id).sort();
    expect(ids({ minSalary: 100000 })).toEqual(["hi", "none"]);
    expect(ids({ minSalary: 100000, requireSalary: true })).toEqual(["hi"]);
    expect(ids({})).toEqual(["hi", "lo", "none"]);
  });

  it("flags undated jobs and ranks them after dated ones", () => {
    const jobs = [job({ id: "u", postedAt: "", company: "U" }), job({ id: "d", postedAt: "2026-11-01T00:00:00Z", company: "D" })];
    expect(isUndated(jobs[0])).toBe(true);
    expect(filterJobs(jobs, criteria({}), NOW).map((j) => j.id)).toEqual(["d", "u"]);
  });

  it("catches the same job worded differently", () => {
    const a = job({ title: "Sr. Data Analyst (Remote)", company: "Acme, Inc." });
    const b = job({ title: "Senior Data Analyst", company: "ACME" });
    expect(dedupeKey(a)).toBe(dedupeKey(b));
    expect(dedupeKey(a)).not.toBe(dedupeKey(job({ title: "Junior Data Analyst", company: "Acme" })));
    expect(filterJobs([a, b], criteria({ titles: ["data analyst"] }), NOW)).toHaveLength(1);
  });
});

describe("title variants", () => {
  it("swaps in same-meaning words", () => {
    const v = titleVariants("Senior Software Engineer");
    expect(v[0]).toBe("Senior Software Engineer");
    expect(v).toContain("Sr Software Engineer");
    expect(v).toContain("Senior Software Developer");
  });
  it("keeps short forms from matching longer words", () => {
    expect(titleMatches("Sr. Data Analyst", "sr data analyst")).toBe(true);
    expect(titleMatches("SRE Data Analyst", "sr data analyst")).toBe(false);
  });
  it("puts wanted titles before variants, without repeats", () => {
    const all = expandTitles(["Data Engineer", "Nurse"]);
    expect(all.slice(0, 2)).toEqual(["Data Engineer", "Nurse"]);
    expect(new Set(all.map((t) => t.toLowerCase())).size).toBe(all.length);
  });
  it("finds a Developer job when you search Engineer", () => {
    const job = { id: "1", title: "Sr Software Developer", company: "Acme", location: "", remote: false, url: "https://x.co", postedAt: "", source: "t", description: "", matchedKeywords: [] };
    const found = filterJobs([job], { ...EMPTY_CRITERIA, titles: ["Senior Software Engineer"] });
    expect(found).toHaveLength(1);
  });
});
