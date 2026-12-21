import { describe, expect, it } from "vitest";
import { EMPTY_FORM, describeSearch, searchRequestFor } from "./jobSearchForm";
import { STARTER_BOARDS } from "./jobSearch";

describe("searchRequestFor", () => {
  it("splits the form's text fields and falls back to the starter boards", () => {
    const req = searchRequestFor({ ...EMPTY_FORM, titles: "Data analyst, BI analyst", keywords: "SQL", location: " Chicago " }, null);
    expect(req.criteria.titles).toEqual(["Data analyst", "BI analyst"]);
    expect(req.criteria.keywords).toEqual(["SQL"]);
    expect(req.criteria.location).toBe("Chicago");
    expect(req.boards).toBe(STARTER_BOARDS);
    expect(req.feeds).toEqual(EMPTY_FORM.feeds);
  });

  it("keeps an empty board list the person chose", () => {
    expect(searchRequestFor(EMPTY_FORM, []).boards).toEqual([]);
  });
});

describe("describeSearch", () => {
  it("names the titles and where", () => {
    expect(describeSearch({ ...EMPTY_FORM, titles: "Data analyst", location: "Chicago, IL" })).toBe(
      "Data analyst · Chicago, IL or remote",
    );
    expect(describeSearch({ ...EMPTY_FORM, titles: "Data analyst", remote: "only" })).toBe("Data analyst · Remote only");
    expect(describeSearch({ ...EMPTY_FORM, location: "Austin", remote: "exclude" })).toBe("Austin");
  });
});
