import { describe, expect, it } from "vitest";
import { scoreJobs, sortByFit } from "./rankJobs";
import type { JobListing } from "./jobSearch";

function job(id: string, description: string): JobListing {
  return {
    id,
    title: "Data Analyst",
    company: "Acme",
    location: "Chicago, IL",
    remote: false,
    url: `https://example.com/${id}`,
    postedAt: "2026-11-25T00:00:00.000Z",
    source: "Greenhouse",
    description,
    matchedKeywords: [],
  };
}

describe("scoreJobs and sortByFit", () => {
  it("puts the posting that fits the resume first, and unscored jobs last", () => {
    const resume = "Data analyst with 4 years of SQL and Tableau dashboards. Used Python for reporting.";
    const jobs = [
      job("none", "We are a friendly team that likes snacks."),
      job("weak", "Requirements: Salesforce, Kubernetes, Terraform, Java."),
      job("strong", "Requirements: SQL, Tableau, Python."),
    ];
    const ranked = sortByFit(scoreJobs(jobs, resume));
    expect(ranked[0].job.id).toBe("strong");
    expect(ranked[0].score).toBeGreaterThan(ranked[1].score ?? -1);
    expect(ranked[ranked.length - 1].score ?? -1).toBeLessThanOrEqual(ranked[1].score ?? -1);
  });

  it("lists the heaviest missing keywords", () => {
    const [r] = scoreJobs([job("a", "Requirements: SQL, Kubernetes.")], "Python only");
    expect(r.missing).toContain("SQL");
  });
});
