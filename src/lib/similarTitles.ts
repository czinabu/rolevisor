import { z } from "zod";
import type { Task } from "./tasks";

export const SimilarTitlesRequestSchema = z.object({
  titles: z.array(z.string()).min(1, "Add at least one job title first."),
});
export type SimilarTitlesRequest = z.infer<typeof SimilarTitlesRequestSchema>;

export const SimilarTitlesResultSchema = z.object({
  titles: z.array(z.string()).describe("Up to 8 other job titles employers use for the same kind of work."),
});
export type SimilarTitlesResult = z.infer<typeof SimilarTitlesResultSchema>;

const SYSTEM = `You help a job seeker find openings that go by a different name.
Given the job titles they search for, list other titles employers commonly use for the same kind of work at about the same level, such as "Developer" for "Engineer" or "Account Manager" for "Client Success Manager".
Keep the seniority the same. Do not list titles for a clearly different career, and do not repeat the titles you were given.
Reply with the titles only, shortest common wording, at most 8.`;

export const similarTitlesTask: Task<SimilarTitlesRequest, SimilarTitlesResult> = {
  weight: "light",
  system: SYSTEM,
  user: ({ titles }) => `Job titles searched:\n${titles.map((t) => `- ${t}`).join("\n")}`,
  input: SimilarTitlesRequestSchema,
  output: SimilarTitlesResultSchema,
};

/** The model's titles, trimmed, short, without repeats of what was already searched. */
export function cleanSimilarTitles(result: SimilarTitlesResult, searched: string[]): string[] {
  const seen = new Set(searched.map((t) => t.toLowerCase()));
  const out: string[] = [];
  for (const raw of result.titles) {
    const t = raw.trim().replace(/\s+/g, " ").slice(0, 80);
    if (t && !seen.has(t.toLowerCase()) && out.length < 8) {
      seen.add(t.toLowerCase());
      out.push(t);
    }
  }
  return out;
}
