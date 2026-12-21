import { z } from "zod";
import { BackgroundSchema } from "./tailor";
import type { Task } from "./tasks";
import { MAX_BOARDS, boardKey, cleanBoards, type Board, type SourceStatus } from "./jobSearch";

// Picks the companies Job search looks at from the person's resume and location, instead of
// the fixed tech list in STARTER_BOARDS. The model only names candidates; the Rolevisor server
// then checks each board really exists (see checkBoards in fetchJobFeeds.ts), because a model
// can guess a board name wrong. Only the checked list is kept.

/** How many candidates to ask for. More than we keep, since some guesses won't check out. */
export const CANDIDATES = 32;
/** How many checked companies to keep. */
export const MAX_SUGGESTED = 25;

export const SuggestCompaniesRequestSchema = z.object({
  resume: z.string().trim().min(1, "Add your resume on the Tailor page first."),
  background: BackgroundSchema,
  titles: z.array(z.string()),
  location: z.string(),
});
export type SuggestCompaniesRequest = z.infer<typeof SuggestCompaniesRequestSchema>;

export const SuggestCompaniesResultSchema = z.object({
  companies: z
    .array(
      z.object({
        name: z.string().describe("The company's name as people know it."),
        ats: z.enum(["greenhouse", "lever", "ashby"]).describe("Which applicant tracking system hosts its public job board."),
        slug: z
          .string()
          .describe(
            "The board's name on that system, exactly as it appears in the careers link: the 'acme' in boards.greenhouse.io/acme, jobs.lever.co/acme, or jobs.ashbyhq.com/acme.",
          ),
        why: z.string().describe("One short sentence on why this company suits the person."),
      }),
    )
    .describe(`About ${CANDIDATES} companies, best fit first.`),
});
export type SuggestCompaniesResult = z.infer<typeof SuggestCompaniesResultSchema>;

const SYSTEM = `You help a job seeker decide which employers to watch for openings. A tool will pull each company's live listings from its public job board, so every company you name must post its jobs on Greenhouse (boards.greenhouse.io/<slug>), Lever (jobs.lever.co/<slug>), or Ashby (jobs.ashbyhq.com/<slug>), and you must give the exact board slug.

Pick companies that hire people with this background, in this person's field, which may well not be tech: healthcare, education, finance, retail, manufacturing, nonprofits, government contractors, media, and so on. If a location is given, include a good share of employers with offices or sites in or near it, plus some that hire remotely. Mix well-known names with mid-size companies. Prefer companies large enough to post openings often.

Only name a company when you are confident it uses that system and that the slug is right; a wrong slug is wasted. Use lowercase slugs with no spaces. Do not repeat a company. Keep each reason to one plain sentence tied to the resume.`;

function userPrompt({ resume, background, titles, location }: SuggestCompaniesRequest): string {
  const about = [
    titles.length && `Job titles they're searching for: ${titles.join(", ")}`,
    background.targetRole && `Target role: ${background.targetRole}`,
    background.experience && `Years of experience: ${background.experience}`,
    background.skills && `Other skills: ${background.skills}`,
    `Location: ${location.trim() || "not given; infer it from the resume if you can, and otherwise favor companies that hire remotely"}`,
  ].filter(Boolean);
  return `${about.join("\n")}\n\nResume:\n${resume}\n\nSuggest about ${CANDIDATES} companies whose public job boards are worth watching.`;
}

export const suggestCompaniesTask: Task<SuggestCompaniesRequest, SuggestCompaniesResult> = {
  // A list of names, not writing: the quick model is enough, and the server checks every guess.
  weight: "light",
  system: SYSTEM,
  user: userPrompt,
  input: SuggestCompaniesRequestSchema,
  output: SuggestCompaniesResultSchema,
};

export interface Suggested {
  boards: Board[];
  /** Why each company was picked, by boardKey. */
  reasons: Record<string, string>;
}

/** The model's answer as boards to check, cleaned and without repeats. */
export function candidateBoards(result: SuggestCompaniesResult): Suggested {
  const boards = cleanBoards(result.companies.map((c) => ({ ats: c.ats, slug: c.slug.trim(), name: c.name.trim() })));
  const keys = new Set(boards.map(boardKey));
  const reasons: Record<string, string> = {};
  for (const c of result.companies) {
    const key = `${c.ats}:${c.slug.trim().toLowerCase()}`;
    if (keys.has(key) && c.why.trim() && !(key in reasons)) reasons[key] = c.why.trim().slice(0, 200);
  }
  return { boards, reasons };
}

/**
 * Keeps the candidates whose boards checked out, in the model's order, up to MAX_SUGGESTED.
 * Boards with open jobs come before empty ones, so a quiet company only fills a spare slot.
 */
export function keepChecked(candidates: Board[], statuses: SourceStatus[]): Board[] {
  const working = candidates.map((board, i) => ({ board, status: statuses[i] })).filter((c) => c.status?.ok);
  const busy = working.filter((c) => c.status.total > 0);
  const quiet = working.filter((c) => c.status.total === 0);
  return [...busy, ...quiet].map((c) => c.board).slice(0, MAX_SUGGESTED);
}

/**
 * The new board list: the checked suggestions, plus any company the person added by link
 * themselves (not a starter and not an earlier suggestion), so a new pick never loses those.
 */
export function mergeSuggested(current: Board[], previousSuggested: string[], starter: Board[], checked: Board[]): Board[] {
  const auto = new Set([...previousSuggested, ...starter.map(boardKey)]);
  const own = current.filter((b) => !auto.has(boardKey(b)));
  const taken = new Set(own.map(boardKey));
  return [...own, ...checked.filter((b) => !taken.has(boardKey(b)))].slice(0, MAX_BOARDS);
}
