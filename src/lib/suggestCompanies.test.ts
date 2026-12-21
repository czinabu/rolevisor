import { describe, expect, it } from "vitest";
import { STARTER_BOARDS, type Board } from "./jobSearch";
import { MAX_SUGGESTED, candidateBoards, keepChecked, mergeSuggested, suggestCompaniesTask } from "./suggestCompanies";

const b = (slug: string, ats: Board["ats"] = "greenhouse"): Board => ({ ats, slug, name: slug });

describe("candidateBoards", () => {
  it("cleans the answer, drops bad slugs and repeats, and keeps the reasons", () => {
    const { boards, reasons } = candidateBoards({
      companies: [
        { name: "Mayo Clinic", ats: "lever", slug: " MayoClinic ", why: "Hospital near you." },
        { name: "Mayo again", ats: "lever", slug: "mayoclinic", why: "Repeat." },
        { name: "Bad", ats: "greenhouse", slug: "not a slug", why: "x" },
        { name: "Acme", ats: "ashby", slug: "acme", why: "" },
      ],
    });
    expect(boards).toEqual([
      { ats: "lever", slug: "mayoclinic", name: "Mayo Clinic" },
      { ats: "ashby", slug: "acme", name: "Acme" },
    ]);
    expect(reasons).toEqual({ "lever:mayoclinic": "Hospital near you." });
  });
});

describe("keepChecked", () => {
  it("keeps boards that exist, busy ones first, in the model's order, up to the cap", () => {
    const cands = [b("quiet"), b("gone"), b("busy1"), b("busy2")];
    const statuses = [
      { name: "q", ok: true, total: 0 },
      { name: "g", ok: false, total: 0, error: "wasn't found" },
      { name: "b1", ok: true, total: 4 },
      { name: "b2", ok: true, total: 9 },
    ];
    expect(keepChecked(cands, statuses).map((x) => x.slug)).toEqual(["busy1", "busy2", "quiet"]);
    const many = Array.from({ length: 40 }, (_, i) => b(`c${i}`));
    expect(keepChecked(many, many.map(() => ({ name: "", ok: true, total: 1 })))).toHaveLength(MAX_SUGGESTED);
  });
});

describe("mergeSuggested", () => {
  it("replaces starters and old picks but keeps companies the person added", () => {
    const own = b("mycompany", "lever");
    const oldPick = b("oldpick");
    const current = [STARTER_BOARDS[0], oldPick, own];
    const result = mergeSuggested(current, ["greenhouse:oldpick"], STARTER_BOARDS, [b("newpick"), b("mycompany", "lever")]);
    expect(result).toEqual([own, b("newpick")]);
  });
});

describe("suggestCompaniesTask", () => {
  it("asks for the person's location, or says to infer it", () => {
    const base = { resume: "Nurse", background: { targetRole: "", experience: "", skills: "", notes: "", education: [] }, titles: ["RN"] };
    expect(suggestCompaniesTask.user({ ...base, location: "Denver, CO" })).toContain("Location: Denver, CO");
    expect(suggestCompaniesTask.user({ ...base, location: "" })).toContain("infer it from the resume");
    expect(suggestCompaniesTask.input.safeParse({ ...base, resume: " ", location: "" }).success).toBe(false);
  });
});
