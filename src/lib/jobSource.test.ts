import { describe, expect, it } from "vitest";
import { sourceMatches } from "./jobSource";

const source = {
  link: "https://jobs.lever.co/acme/123",
  company: "Acme",
  role: "Data Analyst",
  jobPosting: "Data Analyst\nAcme\n\nWe want someone who knows SQL.",
};

describe("sourceMatches", () => {
  it("matches the same posting, ignoring spacing and case", () => {
    expect(sourceMatches(source, "data analyst  acme\nWe want someone who knows SQL.")).toBe(true);
  });

  it("still matches after small edits that keep the title and company", () => {
    expect(sourceMatches(source, "Data Analyst at Acme. SQL and Tableau.")).toBe(true);
  });

  it("doesn't match a different job pasted in", () => {
    expect(sourceMatches(source, "Product Designer at Globex. Figma required.")).toBe(false);
    expect(sourceMatches(source, "")).toBe(false);
  });
});
