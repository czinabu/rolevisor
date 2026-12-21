import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { checkBoards, searchJobs } = await import("./fetchJobFeeds");
import { EMPTY_CRITERIA } from "./jobSearch";

afterEach(() => vi.unstubAllGlobals());

describe("searchJobs", () => {
  it("pulls boards and feeds, filters, and reports sources that failed", async () => {
    const fetch = vi.fn(async (url: string) => {
      if (url.startsWith("https://boards-api.greenhouse.io/v1/boards/acme/")) {
        return Response.json({
          jobs: [
            { id: 1, title: "Data Analyst", absolute_url: "https://boards.greenhouse.io/acme/jobs/1", location: { name: "Chicago" }, content: "" },
            { id: 2, title: "Designer", absolute_url: "https://boards.greenhouse.io/acme/jobs/2", location: { name: "Chicago" }, content: "" },
          ],
        });
      }
      if (url.startsWith("https://remotive.com/api/remote-jobs")) {
        return Response.json({ jobs: [{ id: 7, title: "Data Analyst", company_name: "Beta", url: "https://remotive.com/7" }] });
      }
      return new Response("nope", { status: 404 });
    });
    vi.stubGlobal("fetch", fetch);
    const result = await searchJobs({
      criteria: { ...EMPTY_CRITERIA, titles: ["data analyst"], maxAgeDays: 0 },
      boards: [
        { ats: "greenhouse", slug: "acme", name: "Acme" },
        { ats: "lever", slug: "gone", name: "Gone" },
      ],
      feeds: ["remotive"],
    });
    expect(result.jobs.map((j) => j.id).sort()).toEqual(["greenhouse:acme:1", "remotive:7"]);
    expect(result.sources).toEqual([
      { name: "Acme (Greenhouse)", ok: true, total: 2 },
      expect.objectContaining({ name: "Gone (Lever)", ok: false }),
      { name: "Remotive", ok: true, total: 1 },
    ]);
    const urls = fetch.mock.calls.map((c) => String(c[0]));
    expect(urls).toContain("https://api.lever.co/v0/postings/gone?mode=json");
    expect(urls).toContain("https://remotive.com/api/remote-jobs?limit=100&search=data%20analyst");
  });
});

describe("checkBoards", () => {
  it("says which boards exist and how many openings each has, in order", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        url.includes("/acme/")
          ? Response.json({ jobs: [{ id: 1, title: "Nurse", absolute_url: "https://boards.greenhouse.io/acme/jobs/1" }] })
          : new Response("nope", { status: 404 }),
      ),
    );
    const statuses = await checkBoards([
      { ats: "lever", slug: "gone", name: "Gone" },
      { ats: "greenhouse", slug: "acme", name: "Acme" },
    ]);
    expect(statuses.map((s) => [s.ok, s.total])).toEqual([
      [false, 0],
      [true, 1],
    ]);
  });
});
