import "server-only";

import { getJson } from "./fetchJobFeeds";
import { NAME_LOOKUP_ATS, boardFromLink, nameFromSlug, rankFoundBoards, slugGuesses, type Ats, type Board, type FoundBoard } from "./jobSearch";

// Finds a company's public job board from its name, for "add a company" on the Job search page.
// Boards are named after the company on most systems, so this tries a few likely names on each
// one and keeps the boards that exist and have openings. Every address is a fixed API host with a
// checked board name in it. Workday boards can't be guessed (they need a site name too).

const CACHE_SECONDS = 6 * 60 * 60;

type Obj = Record<string, unknown>;
const list = (v: unknown): Obj[] => (Array.isArray(v) ? (v as Obj[]) : []);
const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/** The board's real name and open job count, or null when there's no such board. */
async function probe(ats: Ats, slug: string): Promise<{ name: string; jobs: number } | null> {
  const s = encodeURIComponent(slug);
  switch (ats) {
    case "greenhouse": {
      const jobs = list(((await getJson(`https://boards-api.greenhouse.io/v1/boards/${s}/jobs`, CACHE_SECONDS)) as Obj)?.jobs);
      return { name: text(jobs[0]?.company_name), jobs: jobs.length };
    }
    case "lever":
      return { name: "", jobs: list(await getJson(`https://api.lever.co/v0/postings/${s}?mode=json`, CACHE_SECONDS)).length };
    case "ashby":
      return { name: "", jobs: list(((await getJson(`https://api.ashbyhq.com/posting-api/job-board/${s}`, CACHE_SECONDS)) as Obj)?.jobs).length };
    case "smartrecruiters": {
      const data = (await getJson(`https://api.smartrecruiters.com/v1/companies/${s}/postings?limit=1`, CACHE_SECONDS)) as Obj;
      const first = list(data?.content)[0];
      return { name: text((first?.company as Obj | undefined)?.name), jobs: Number(data?.totalFound) || 0 };
    }
    case "recruitee": {
      const offers = list(((await getJson(`https://${s}.recruitee.com/api/offers/`, CACHE_SECONDS)) as Obj)?.offers);
      return { name: text(offers[0]?.company_name), jobs: offers.length };
    }
    case "workable": {
      const data = (await getJson(`https://apply.workable.com/api/v1/widget/accounts/${s}`, CACHE_SECONDS)) as Obj;
      return { name: text(data?.name), jobs: list(data?.jobs).length };
    }
    default:
      return null;
  }
}

/** Boards that match the typed company name and have open jobs, most likely first. */
export async function findBoards(typed: string): Promise<FoundBoard[]> {
  const tries: { ats: Ats; slug: string }[] = [];
  const guesses = slugGuesses(typed);
  // The first word alone ("general" for "General Motors") only counts where the board says whose it is.
  const loose = guesses.length > 3 ? guesses[3] : "";
  for (const slug of guesses) {
    for (const ats of NAME_LOOKUP_ATS) {
      // Only SmartRecruiters names use capitals; elsewhere the capitalized guess repeats the first.
      if (/[A-Z]/.test(slug) !== (ats === "smartrecruiters")) continue;
      tries.push({ ats, slug });
    }
  }
  const answers = await Promise.allSettled(
    tries.map(async ({ ats, slug }): Promise<FoundBoard | null> => {
      const board: Board | null = boardFromLink(`${ats}:${slug}`);
      if (!board) return null;
      const found = await probe(ats, slug);
      if (!found || found.jobs < 1 || (slug === loose && !found.name)) return null;
      return { ...board, name: found.name || typed.trim() || nameFromSlug(slug), jobs: found.jobs };
    }),
  );
  const found = answers.flatMap((a) => (a.status === "fulfilled" && a.value ? [a.value] : []));
  return rankFoundBoards(typed, found).slice(0, 5);
}
