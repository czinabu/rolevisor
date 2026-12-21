import { beforeEach, describe, expect, it } from "vitest";
import {
  InterviewPrepResultSchema,
  interviewPrepTask,
  loadPrep,
  prepToText,
  savePrep,
  type InterviewPrepResult,
} from "./interviewPrep";

const background = { targetRole: "", experience: "", skills: "", notes: "", education: [] };

const prep: InterviewPrepResult = {
  questions: [{ question: "Tell me about a time you led a project", why: "Checks ownership.", answer: "I led the move — and it worked." }],
  screening: [
    { question: "Salary expectations?", answer: "I'm looking for [range].", needsYou: false },
    { question: "Why this company?", answer: "The posting says it builds tools for nurses.", needsYou: false },
  ],
  askThem: ["What does a good first month look like?"],
  notes: ["Be ready to explain the 2022 gap."],
};

describe("interviewPrepTask", () => {
  it("needs a resume and a posting", () => {
    expect(interviewPrepTask.input.safeParse({ resume: "", background, jobPosting: "x" }).success).toBe(false);
    expect(interviewPrepTask.input.safeParse({ resume: "x", background, jobPosting: "" }).success).toBe(false);
    expect(interviewPrepTask.input.safeParse({ resume: "x", background, jobPosting: "y" }).success).toBe(true);
  });

  it("includes the company and role in the prompt", () => {
    const text = interviewPrepTask.user({ resume: "r", background, jobPosting: "p", company: "Acme", role: "Analyst" });
    expect(text).toContain("Company: Acme");
    expect(text).toContain("Role: Analyst");
  });

  it("removes dashes and flags templates that still have a placeholder", () => {
    const cleaned = interviewPrepTask.clean!(prep);
    expect(cleaned.questions[0].answer).not.toContain("—");
    expect(cleaned.screening[0].needsYou).toBe(true);
    expect(cleaned.screening[1].needsYou).toBe(false);
  });
});

describe("saved prep", () => {
  beforeEach(() => {
    const data = new Map<string, string>();
    globalThis.localStorage = {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
    } as unknown as Storage;
  });

  it("keeps prep by application id and can remove it", () => {
    savePrep("a", prep);
    expect(loadPrep().a).toEqual(prep);
    savePrep("a", null);
    expect(loadPrep()).toEqual({});
  });

  it("ignores saved entries that are malformed", () => {
    localStorage.setItem("job-helper:interview-prep", JSON.stringify({ a: { questions: 1 }, b: prep }));
    expect(Object.keys(loadPrep())).toEqual(["b"]);
    expect(InterviewPrepResultSchema.safeParse(loadPrep().b).success).toBe(true);
  });
});

describe("prepToText", () => {
  it("lists every section", () => {
    const text = prepToText(prep);
    expect(text).toContain("LIKELY INTERVIEW QUESTIONS");
    expect(text).toContain("SCREENING QUESTIONS");
    expect(text).toContain("QUESTIONS TO ASK THEM");
    expect(text).toContain("Be ready to explain");
  });
});
