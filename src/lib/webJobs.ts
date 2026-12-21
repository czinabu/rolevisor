// "Search the whole web" for the Job search page. Claude's web search tool runs on the visitor's
// own API key, straight from their browser (see searchWebForJobs in claude.ts), so it costs them
// a little each time and is always opt-in. This file is the plain part: the prompt, reading
// Claude's answer back into listings, and working out what a search cost. It has no network, so
// it can be tested on its own.
//
// Searches are limited to the sites companies use to take applications, so every result is a
// real posting someone can apply to, not a job-board ad or an article. Postings on Greenhouse,
// Lever, and Ashby also point to a company board that Rolevisor can read for free, so the page
// checks those boards right after (which also drops postings that have since closed) and offers
// to save the companies so later searches find them without paying for web search again.

import { decodeEntities } from "./jobLink";
import { boardFromLink, boardKey, type Board, type JobListing, type SearchCriteria } from "./jobSearch";

/** Where companies post openings that people apply to directly. Subdomains count too. */
export const WEB_JOB_DOMAINS = [
  "boards.greenhouse.io",
  "job-boards.greenhouse.io",
  "jobs.lever.co",
  "jobs.ashbyhq.com",
  "myworkdayjobs.com",
  "icims.com",
  "jobs.smartrecruiters.com",
  "apply.workable.com",
  "jobs.jobvite.com",
  "bamboohr.com",
  "recruitee.com",
  "usajobs.gov",
];

/** The most titles one web search covers. Each title is about one search, and searches cost money. */
export const WEB_TITLES = 3;
const MAX_WEB_JOBS = 40;

/** Shown before the person turns web search on. Checked against Anthropic's prices (Dec 2026). */
export const WEB_SEARCH_COST = "about 2 to 5 cents a search";

const SOURCE_LABELS: [RegExp, string][] = [
  [/(^|\.)greenhouse\.io$/, "Greenhouse"],
  [/^jobs\.(eu\.)?lever\.co$/, "Lever"],
  [/^jobs\.ashbyhq\.com$/, "Ashby"],
  [/(^|\.)myworkdayjobs\.com$/, "Workday"],
  [/(^|\.)icims\.com$/, "iCIMS"],
  [/(^|\.)smartrecruiters\.com$/, "SmartRecruiters"],
  [/(^|\.)workable\.com$/, "Workable"],
  [/(^|\.)jobvite\.com$/, "Jobvite"],
  [/(^|\.)bamboohr\.com$/, "BambooHR"],
  [/(^|\.)recruitee\.com$/, "Recruitee"],
  [/(^|\.)usajobs\.gov$/, "USAJOBS"],
];

/** "Workday" for a myworkdayjobs.com link, or null when the link isn't on a hiring site. */
export function hiringSite(url: string): string | null {
  let host: string;
  try {
    const u = new URL(url);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    host = u.hostname.toLowerCase();
  } catch {
    return null;
  }
  return SOURCE_LABELS.find(([re]) => re.test(host))?.[1] ?? null;
}

/** The same posting whatever its tracking bits: no query, no hash, no trailing slash, any case. */
export function urlKey(url: string): string {
  try {
    const u = new URL(url);
    return `${u.hostname.toLowerCase().replace(/^www\./, "")}${u.pathname.replace(/\/+$/, "")}`.toLowerCase();
  } catch {
    return url.trim().toLowerCase();
  }
}

export const WEB_SYSTEM = `You find open job postings on the web for a job seeker, using the web search tool.
Search once for each job title you are given, worded like a person looking for that job (for example "data analyst jobs Chicago IL"). Do not search more than you are allowed.
Report only individual job postings that appear in the search results: one opening each, on the company's application site. Skip careers home pages, lists of many jobs, search pages, and postings that say they are closed or no longer accepting applications.
Never make up a posting or a link. Copy each link exactly as it appears in the search results.
Reply with only a JSON array and no other text, like this:
[{"title": "Data Analyst", "company": "Acme", "location": "Chicago, IL", "remote": false, "postedAt": "2026-12-01", "summary": "One sentence on what the job is.", "url": "https://..."}]
Leave a field as an empty string when the results don't say. "remote" is true only when the posting says the job is remote. List at most ${MAX_WEB_JOBS} postings, best matches first. If nothing fits, reply with [].`;

/** What Claude is asked to look for: the person's search, minus anything about their resume. */
export function webSearchRequest(criteria: SearchCriteria): string {
  const titles = criteria.titles.slice(0, WEB_TITLES);
  const where =
    criteria.remote === "only"
      ? "Remote jobs only."
      : criteria.location
      ? `Location: ${criteria.location}${criteria.remote === "exclude" ? " (not remote)" : " (remote jobs are fine too)"}.`
      : criteria.remote === "exclude"
      ? "Any location, but not remote."
      : "Any location.";
  const lines = [
    `Job titles: ${titles.join("; ")}`,
    where,
    criteria.keywords.length ? `Nice to have: postings that mention ${criteria.keywords.join(", ")}.` : "",
    criteria.exclude.length ? `Skip titles or companies with: ${criteria.exclude.join(", ")}.` : "",
    criteria.maxAgeDays > 0 ? `Prefer postings from the last ${criteria.maxAgeDays} days.` : "",
  ];
  return lines.filter(Boolean).join("\n");
}

/** How many searches one request may run: one per title, plus one spare for a retry. */
export function webSearchLimit(criteria: SearchCriteria): number {
  return Math.min(WEB_TITLES, Math.max(1, criteria.titles.length)) + 1;
}

type Obj = Record<string, unknown>;
const str = (v: unknown): string => (typeof v === "string" ? decodeEntities(v).trim() : "");

/** The JSON array in Claude's reply, even with a sentence or a code fence around it. */
function jsonArray(text: string): unknown[] {
  const start = text.indexOf("[");
  const end = text.lastIndexOf("]");
  if (start < 0 || end <= start) return [];
  try {
    const parsed: unknown = JSON.parse(text.slice(start, end + 1));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function isoDay(value: string): string {
  if (!/^\d{4}-\d{2}-\d{2}/.test(value)) return "";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? "" : d.toISOString();
}

/**
 * Claude's answer as listings. A posting is kept only when its link is one the web search
 * actually returned (so nothing made up gets through) and it's on a hiring site.
 */
export function readWebJobs(text: string, resultUrls: Iterable<string>): JobListing[] {
  const returned = new Map<string, string>();
  for (const u of resultUrls) returned.set(urlKey(u), u);
  const seen = new Set<string>();
  const jobs: JobListing[] = [];
  for (const item of jsonArray(text)) {
    if (!item || typeof item !== "object") continue;
    const j = item as Obj;
    const key = urlKey(str(j.url));
    // Use the search result's own link, not Claude's copy of it.
    const url = returned.get(key);
    const site = url ? hiringSite(url) : null;
    const title = str(j.title).slice(0, 200);
    if (!url || !site || !title || seen.has(key)) continue;
    seen.add(key);
    const location = str(j.location).slice(0, 200);
    jobs.push({
      id: `web:${key}`,
      title,
      company: str(j.company).slice(0, 120),
      location,
      remote: j.remote === true || /\bremote\b/i.test(location),
      url,
      postedAt: isoDay(str(j.postedAt)),
      source: site,
      description: str(j.summary).slice(0, 600),
      matchedKeywords: [],
    });
    if (jobs.length >= MAX_WEB_JOBS) break;
  }
  return jobs;
}

/**
 * Splits the web finds into company boards Rolevisor can read for free (Greenhouse, Lever,
 * Ashby: their full, current list replaces the web copy) and the rest, which are kept as found.
 */
export function splitWebJobs(jobs: JobListing[]): { boards: Board[]; others: JobListing[] } {
  const boards = new Map<string, Board>();
  const others: JobListing[] = [];
  for (const job of jobs) {
    const board = boardFromLink(job.url);
    if (!board) {
      others.push(job);
      continue;
    }
    const k = boardKey(board);
    if (!boards.has(k)) boards.set(k, job.company ? { ...board, name: job.company } : board);
  }
  return { boards: [...boards.values()], others };
}

// ---------------------------------------------------------------------------------------------
// Cost

/** Anthropic's per-million-token prices (Dec 2026), matched by model family. */
const PRICES: [RegExp, { input: number; output: number }][] = [
  [/haiku/i, { input: 0.1, output: 0.5 }],
  [/sonnet/i, { input: 2, output: 10 }],
  [/opus/i, { input: 4, output: 20 }],
];
export const PRICE_PER_SEARCH = 0.01;

export interface WebUsage {
  inputTokens: number;
  outputTokens: number;
  searches: number;
}

/** What a run cost in dollars, or null when the model's price isn't known here. */
export function webSearchCost(model: string, usage: WebUsage): number | null {
  const price = PRICES.find(([re]) => re.test(model))?.[1];
  if (!price) return null;
  return (usage.inputTokens * price.input + usage.outputTokens * price.output) / 1_000_000 + usage.searches * PRICE_PER_SEARCH;
}

/** "4 cents", "under 1 cent", or "$0.12". */
export function formatCost(dollars: number): string {
  if (dollars < 0.01) return "under 1 cent";
  if (dollars < 0.995) {
    const cents = Math.round(dollars * 100);
    return `${cents} cent${cents === 1 ? "" : "s"}`;
  }
  return `$${dollars.toFixed(2)}`;
}
