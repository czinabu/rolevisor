// Live job openings for the Job search page. The fetching happens on the Rolevisor server
// (src/app/api/job-search/route.ts, via src/lib/fetchJobFeeds.ts) because browsers can't read
// other sites' APIs. This file is the plain part, shared by the page and the server: the types,
// the readers that turn each source's answer into listings, and the criteria filter. It has no
// network, so it can be tested on its own.
//
// Sources are public APIs only: company job boards on Greenhouse, Lever, and Ashby, plus the
// keyless job feeds (Remotive, Jobicy, Arbeitnow, Himalayas, RemoteOK, The Muse). No LinkedIn or Indeed scraping.

import { decodeEntities, htmlToText } from "./jobLink";

export type Ats = "greenhouse" | "lever" | "ashby";

/** A company's job board on an applicant tracking system, like Greenhouse's "stripe". */
export interface Board {
  ats: Ats;
  slug: string;
  /** The company's name as people know it. */
  name: string;
}

export type FeedId = "remotive" | "jobicy" | "arbeitnow" | "himalayas" | "remoteok" | "themuse";

export const FEEDS: Record<FeedId, { label: string; site: string }> = {
  remotive: { label: "Remotive", site: "https://remotive.com" },
  jobicy: { label: "Jobicy", site: "https://jobicy.com" },
  arbeitnow: { label: "Arbeitnow", site: "https://www.arbeitnow.com" },
  himalayas: { label: "Himalayas", site: "https://himalayas.app" },
  remoteok: { label: "Remote OK", site: "https://remoteok.com" },
  themuse: { label: "The Muse", site: "https://www.themuse.com" },
};

export const ATS_LABELS: Record<Ats, string> = { greenhouse: "Greenhouse", lever: "Lever", ashby: "Ashby" };

/** One opening, the same shape whichever source it came from. */
export interface JobListing {
  /** Stable across searches ("greenhouse:stripe:123"), so later steps can hide jobs already seen. */
  id: string;
  title: string;
  company: string;
  location: string;
  remote: boolean;
  /** The posting on the company's or feed's own site, where the person applies. */
  url: string;
  /** ISO date, or empty when the source doesn't say. */
  postedAt: string;
  /** Where it came from, like "Greenhouse" or "Remotive". */
  source: string;
  /** The posting as plain text, cut to DESCRIPTION_CHARS. */
  description: string;
  /** Which of the person's keywords the posting mentions. */
  matchedKeywords: string[];
  /** Pay range in US dollars a year, when the posting states one. Absent when it doesn't. */
  salaryMin?: number;
  salaryMax?: number;
}

export type RemotePreference = "include" | "only" | "exclude";

export interface SearchCriteria {
  /** Job titles to look for. A job matches if its title has every word of any one of them. */
  titles: string[];
  /** A city, state, or country. Empty means anywhere. */
  location: string;
  remote: RemotePreference;
  /** When given, a job must mention at least one of these somewhere in the posting. */
  keywords: string[];
  /** Hides jobs with any of these in the title or company, like "Senior" or a company's name. */
  exclude: string[];
  /** Hides jobs posted longer ago than this. 0 means no limit. */
  maxAgeDays: number;
  /** Hides jobs whose stated pay tops out below this (US dollars a year). 0 means no minimum. */
  minSalary: number;
  /** With a minimum set, also hides jobs that state no pay. Off by default since most don't. */
  requireSalary: boolean;
}

export interface SearchRequest {
  criteria: SearchCriteria;
  boards: Board[];
  feeds: FeedId[];
}

export interface SourceStatus {
  /** "Stripe (Greenhouse)" or "Remotive". */
  name: string;
  ok: boolean;
  /** Openings the source had before filtering. */
  total: number;
  error?: string;
}

export interface SearchResult {
  jobs: JobListing[];
  sources: SourceStatus[];
  /** How many matched before the cap, so the page can say "showing 200 of 340". */
  matched: number;
}

export const DESCRIPTION_CHARS = 6000;
export const MAX_RESULTS = 200;
export const MAX_BOARDS = 40;
export const MAX_TERMS = 15;

export const EMPTY_CRITERIA: SearchCriteria = {
  titles: [],
  location: "",
  remote: "include",
  keywords: [],
  exclude: [],
  maxAgeDays: 30,
  minSalary: 0,
  requireSalary: false,
};

/**
 * A starter list of well-known companies whose boards are public. People can remove these and
 * add their own from any Greenhouse, Lever, or Ashby careers link.
 */
export const STARTER_BOARDS: Board[] = [
  { ats: "greenhouse", slug: "airbnb", name: "Airbnb" },
  { ats: "greenhouse", slug: "airtable", name: "Airtable" },
  { ats: "greenhouse", slug: "asana", name: "Asana" },
  { ats: "greenhouse", slug: "cloudflare", name: "Cloudflare" },
  { ats: "greenhouse", slug: "coinbase", name: "Coinbase" },
  { ats: "greenhouse", slug: "datadog", name: "Datadog" },
  { ats: "greenhouse", slug: "discord", name: "Discord" },
  { ats: "greenhouse", slug: "dropbox", name: "Dropbox" },
  { ats: "greenhouse", slug: "duolingo", name: "Duolingo" },
  { ats: "greenhouse", slug: "figma", name: "Figma" },
  { ats: "greenhouse", slug: "gitlab", name: "GitLab" },
  { ats: "greenhouse", slug: "instacart", name: "Instacart" },
  { ats: "greenhouse", slug: "lyft", name: "Lyft" },
  { ats: "greenhouse", slug: "pinterest", name: "Pinterest" },
  { ats: "greenhouse", slug: "reddit", name: "Reddit" },
  { ats: "greenhouse", slug: "robinhood", name: "Robinhood" },
  { ats: "greenhouse", slug: "stripe", name: "Stripe" },
  { ats: "lever", slug: "palantir", name: "Palantir" },
  { ats: "lever", slug: "spotify", name: "Spotify" },
  { ats: "ashby", slug: "linear", name: "Linear" },
  { ats: "ashby", slug: "notion", name: "Notion" },
  { ats: "ashby", slug: "openai", name: "OpenAI" },
  { ats: "ashby", slug: "ramp", name: "Ramp" },
];

const SLUG = /^[a-z0-9][a-z0-9._-]{0,79}$/i;

export function isValidSlug(slug: string): boolean {
  return SLUG.test(slug);
}

/** "acme-corp" -> "Acme Corp", for boards that don't say the company's name. */
export function nameFromSlug(slug: string): string {
  return slug
    .split(/[-_.]+/)
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join(" ");
}

/**
 * The board behind a careers link or a bare "greenhouse:acme", or null when it isn't one.
 * Handles boards.greenhouse.io/acme, job-boards.greenhouse.io/acme/jobs/1, jobs.lever.co/acme,
 * and jobs.ashbyhq.com/acme, with or without https:// and a job id.
 */
export function boardFromLink(input: string): Board | null {
  const text = input.trim();
  const short = text.match(/^(greenhouse|lever|ashby)\s*[:/]\s*([^\s/]+)$/i);
  if (short) {
    const slug = short[2];
    return isValidSlug(slug) ? { ats: short[1].toLowerCase() as Ats, slug: slug.toLowerCase(), name: nameFromSlug(slug) } : null;
  }
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  const first = url.pathname.split("/").filter(Boolean)[0] ?? "";
  let ats: Ats | null = null;
  let slug = first;
  if (/(^|\.)greenhouse\.io$/.test(host)) {
    ats = "greenhouse";
    // boards.greenhouse.io/embed/job_board?for=acme
    slug = url.searchParams.get("for") ?? (first === "embed" ? "" : first);
  } else if (host === "jobs.lever.co" || host === "jobs.eu.lever.co") ats = "lever";
  else if (host === "jobs.ashbyhq.com") ats = "ashby";
  if (!ats || !slug || !isValidSlug(slug)) return null;
  return { ats, slug: slug.toLowerCase(), name: nameFromSlug(slug) };
}

export function boardKey(b: Board): string {
  return `${b.ats}:${b.slug.toLowerCase()}`;
}

// ---------------------------------------------------------------------------------------------
// Reading each source's answer

type Obj = Record<string, unknown>;

const str = (v: unknown): string => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");
const arr = (v: unknown): Obj[] => (Array.isArray(v) ? (v.filter((x) => x && typeof x === "object") as Obj[]) : []);
const REMOTE_WORDS = /\b(remote|anywhere|distributed|work from home|wfh)\b/i;

function isoDate(value: unknown): string {
  if (value === undefined || value === null || value === "") return "";
  const d = typeof value === "number" ? new Date(value) : new Date(str(value));
  return Number.isNaN(d.getTime()) ? "" : d.toISOString();
}

function cut(text: string): string {
  return text.length > DESCRIPTION_CHARS ? `${text.slice(0, DESCRIPTION_CHARS).trimEnd()}…` : text;
}

const HOURS_PER_YEAR = 2080;

/**
 * A stated US-dollar pay range in the text, as dollars a year: "$120,000 - $150,000", "$95k to
 * $120k", or "$45 - $60 per hour". Other currencies and single figures are ignored, since a lone
 * dollar amount is as likely a bonus or budget as the pay.
 */
export function parseSalary(text: string): { min: number; max: number } | null {
  const re =
    /\$\s?(\d[\d,]*(?:\.\d+)?)\s*(k)?\s*(?:-|–|—|to)\s*\$?\s?(\d[\d,]*(?:\.\d+)?)\s*(k)?(\s*(?:\/|per|an|a)\s*(?:hr|hour|yr|year|annum))?(?!\s*(?:m\b|mm\b|million|billion|bn?\b))/gi;
  for (const m of text.matchAll(re)) {
    let lo = parseFloat(m[1].replace(/,/g, ""));
    let hi = parseFloat(m[3].replace(/,/g, ""));
    if (m[2] || m[4]) {
      lo *= 1000;
      hi *= 1000;
    }
    if (hi < lo) continue;
    if (/h/i.test(m[5] ?? "") || (hi < 500 && !m[2] && !m[4])) {
      lo *= HOURS_PER_YEAR;
      hi *= HOURS_PER_YEAR;
    }
    // Below $20k or above $1.5M a year is more likely a price or a headcount than pay.
    if (lo >= 20_000 && hi <= 1_500_000) return { min: Math.round(lo), max: Math.round(hi) };
  }
  return null;
}

function listing(
  partial: Omit<JobListing, "matchedKeywords" | "remote" | "description"> & { description: string; remote?: boolean; salaryText?: string },
): JobListing | null {
  if (!partial.title || !partial.url || !/^https?:\/\//i.test(partial.url)) return null;
  const { salaryText, ...rest } = partial;
  const pay = parseSalary(`${salaryText ?? ""}\n${partial.description}`);
  return {
    ...rest,
    ...(pay ? { salaryMin: pay.min, salaryMax: pay.max } : {}),
    title: decodeEntities(partial.title),
    company: decodeEntities(partial.company),
    remote: partial.remote || REMOTE_WORDS.test(partial.location),
    description: cut(partial.description),
    matchedKeywords: [],
  };
}

/** boards-api.greenhouse.io/v1/boards/<slug>/jobs?content=true */
export function readGreenhouse(data: unknown, board: Board): JobListing[] {
  return arr((data as Obj)?.jobs)
    .map((j) =>
      listing({
        id: `greenhouse:${board.slug}:${str(j.id)}`,
        title: str(j.title),
        company: str(j.company_name) || board.name,
        location: str((j.location as Obj | undefined)?.name),
        url: str(j.absolute_url),
        postedAt: isoDate(j.first_published ?? j.updated_at),
        source: "Greenhouse",
        // Greenhouse sends the HTML with its tags escaped.
        description: htmlToText(decodeEntities(str(j.content))),
      }),
    )
    .filter((j): j is JobListing => j !== null);
}

/** api.lever.co/v0/postings/<slug>?mode=json */
export function readLever(data: unknown, board: Board): JobListing[] {
  return arr(data)
    .map((j) => {
      const cat = (j.categories ?? {}) as Obj;
      const lists = arr(j.lists).map((l) => `${str(l.text)}\n${htmlToText(`<ul>${str(l.content)}</ul>`)}`);
      const description = [str(j.descriptionPlain) || htmlToText(str(j.description)), ...lists, str(j.additionalPlain)]
        .filter(Boolean)
        .join("\n\n");
      const places = Array.isArray(cat.allLocations) ? cat.allLocations.map(str).filter(Boolean) : [];
      return listing({
        id: `lever:${board.slug}:${str(j.id)}`,
        title: str(j.text),
        company: board.name,
        location: (places.length ? places.slice(0, 3).join("; ") : str(cat.location)) || "",
        remote: str(j.workplaceType) === "remote",
        url: str(j.hostedUrl),
        postedAt: isoDate(j.createdAt),
        source: "Lever",
        description,
      });
    })
    .filter((j): j is JobListing => j !== null);
}

/** api.ashbyhq.com/posting-api/job-board/<slug> */
export function readAshby(data: unknown, board: Board): JobListing[] {
  return arr((data as Obj)?.jobs)
    .filter((j) => j.isListed !== false)
    .map((j) => {
      const places = [str(j.location), ...arr(j.secondaryLocations).map((l) => str(l.location))].filter(Boolean);
      return listing({
        id: `ashby:${board.slug}:${str(j.id)}`,
        title: str(j.title),
        company: board.name,
        location: [...new Set(places)].slice(0, 3).join("; "),
        remote: j.isRemote === true || str(j.workplaceType).toLowerCase() === "remote",
        url: str(j.jobUrl),
        postedAt: isoDate(j.publishedAt),
        source: "Ashby",
        description: str(j.descriptionPlain) || htmlToText(str(j.descriptionHtml)),
      });
    })
    .filter((j): j is JobListing => j !== null);
}

/** remotive.com/api/remote-jobs?search=... Every job there is remote. */
export function readRemotive(data: unknown): JobListing[] {
  return arr((data as Obj)?.jobs)
    .map((j) =>
      listing({
        id: `remotive:${str(j.id)}`,
        title: str(j.title),
        company: str(j.company_name),
        location: ["Remote", str(j.candidate_required_location)].filter(Boolean).join(" · "),
        remote: true,
        url: str(j.url),
        postedAt: isoDate(j.publication_date),
        source: "Remotive",
        description: htmlToText(str(j.description)),
        salaryText: str(j.salary),
      }),
    )
    .filter((j): j is JobListing => j !== null);
}

/** jobicy.com/api/v2/remote-jobs?tag=... Every job there is remote. */
export function readJobicy(data: unknown): JobListing[] {
  return arr((data as Obj)?.jobs)
    .map((j) =>
      listing({
        id: `jobicy:${str(j.id)}`,
        title: str(j.jobTitle),
        company: str(j.companyName),
        location: ["Remote", str(j.jobGeo)].filter(Boolean).join(" · "),
        remote: true,
        url: str(j.url),
        postedAt: isoDate(j.pubDate),
        source: "Jobicy",
        description: htmlToText(str(j.jobDescription) || str(j.jobExcerpt)),
        salaryText:
          str(j.salaryCurrency).toUpperCase() === "USD" && Number(j.salaryMin) > 0 && Number(j.salaryMax) > 0
            ? `$${Number(j.salaryMin)} - $${Number(j.salaryMax)}${/hour/i.test(str(j.salaryPeriod)) ? " per hour" : ""}`
            : "",
      }),
    )
    .filter((j): j is JobListing => j !== null);
}

/** arbeitnow.com/api/job-board-api. Mostly Europe; each job says whether it is remote. */
export function readArbeitnow(data: unknown): JobListing[] {
  return arr((data as Obj)?.data)
    .map((j) =>
      listing({
        id: `arbeitnow:${str(j.slug) || str(j.url)}`,
        title: str(j.title),
        company: str(j.company_name),
        location: [j.remote === true ? "Remote" : "", str(j.location)].filter(Boolean).join(" · "),
        remote: j.remote === true,
        url: str(j.url),
        postedAt: isoDate(typeof j.created_at === "number" ? j.created_at * 1000 : j.created_at),
        source: "Arbeitnow",
        description: htmlToText(str(j.description)),
      }),
    )
    .filter((j): j is JobListing => j !== null);
}

/** himalayas.app/jobs/api/search?q=... Every job there is remote. Apply links must stay as given. */
export function readHimalayas(data: unknown): JobListing[] {
  return arr((data as Obj)?.jobs)
    .map((j) => {
      const limits = (Array.isArray(j.locationRestrictions) ? j.locationRestrictions : []).map(str).filter(Boolean);
      const where = limits.length ? limits.join(", ") : "Anywhere";
      const pub = j.pubDate;
      return listing({
        id: `himalayas:${str(j.guid) || str(j.applicationLink)}`,
        title: str(j.title),
        company: str(j.companyName),
        location: `Remote · ${where}`,
        remote: true,
        url: str(j.applicationLink) || str(j.guid),
        postedAt: isoDate(typeof pub === "number" && pub < 1e11 ? pub * 1000 : pub),
        source: "Himalayas",
        description: htmlToText(str(j.description)) || str(j.excerpt),
      });
    })
    .filter((j): j is JobListing => j !== null);
}

/** remoteok.com/api. The first item in the list is a legal notice, not a job. Every job is remote. */
export function readRemoteOk(data: unknown): JobListing[] {
  if (!Array.isArray(data)) return [];
  return (data as Obj[])
    .filter((j) => j && typeof j === "object" && (j.position || j.title))
    .map((j) =>
      listing({
        id: `remoteok:${str(j.id)}`,
        title: str(j.position) || str(j.title),
        company: str(j.company),
        location: ["Remote", str(j.location)].filter(Boolean).join(" · "),
        remote: true,
        url: str(j.url) || str(j.apply_url),
        postedAt: isoDate(j.date),
        source: "Remote OK",
        description: htmlToText(str(j.description)),
      }),
    )
    .filter((j): j is JobListing => j !== null);
}

/** themuse.com/api/public/jobs?page=... Mostly US, mixed remote and on-site, and several offices per job. */
export function readTheMuse(data: unknown): JobListing[] {
  return arr((data as Obj)?.results)
    .map((j) => {
      const places = arr(j.locations).map((l) => str((l as Obj)?.name)).filter(Boolean);
      const refs = (j.refs ?? {}) as Obj;
      return listing({
        id: `themuse:${str(j.id)}`,
        title: str(j.name),
        company: str(((j.company ?? {}) as Obj).name),
        location: places.join("; "),
        url: str(refs.landing_page),
        postedAt: isoDate(j.publication_date),
        source: "The Muse",
        description: htmlToText(str(j.contents)),
      });
    })
    .filter((j): j is JobListing => j !== null);
}

// ---------------------------------------------------------------------------------------------
// Filtering

/** Splits "Data analyst, BI analyst" or one-per-line text into terms, without blanks or repeats. */
export function splitTerms(text: string): string[] {
  const seen = new Set<string>();
  return text
    .split(/[,;\n]+/)
    .map((t) => t.trim().replace(/\s+/g, " "))
    .filter((t) => {
      const k = t.toLowerCase();
      if (!t || seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .slice(0, MAX_TERMS);
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** True when the text has the phrase as whole words ("analyst" matches "Analyst II", not "analysts"). */
export function hasPhrase(text: string, phrase: string): boolean {
  const p = phrase.trim();
  if (!p) return false;
  return new RegExp(`(^|[^a-z0-9])${escape(p).replace(/\s+/g, "\\s+")}($|[^a-z0-9])`, "i").test(text);
}

const FILLER = new Set(["a", "an", "and", "the", "of", "for", "in", "to", "&", "-", "/"]);

/** Short forms that must end where they end, so "sr" matches "Sr." but not "SRE". */
const ABBREVIATIONS = new Set(["sr", "jr", "mgr", "swe", "eng", "assoc", "rep", "admin"]);

const titleWords = (title: string) =>
  title
    .toLowerCase()
    .split(/[\s,/()-]+/)
    .filter((w) => w && !FILLER.has(w));

/**
 * True when the job title has every word of the wanted title, in any order, so "Data Analyst"
 * matches "Analyst, Data Platform" and "Senior Data Analyst". Words can be a prefix, so
 * "engineer" also matches "Engineering".
 */
export function titleMatches(jobTitle: string, wanted: string): boolean {
  const words = titleWords(wanted);
  if (!words.length) return false;
  return words.every((w) => new RegExp(`(^|[^a-z0-9])${escape(w)}${ABBREVIATIONS.has(w) ? "($|[^a-z0-9])" : ""}`, "i").test(jobTitle));
}

/** Words that mean the same in a job title. Each row swaps with any other word in it. */
const SYNONYMS: string[][] = [
  ["senior", "sr"],
  ["junior", "jr"],
  ["manager", "mgr"],
  ["associate", "assoc"],
  ["representative", "rep"],
  ["administrator", "admin"],
  ["engineer", "developer", "programmer"],
  ["engineering", "development"],
  ["swe", "software engineer", "software developer"],
  ["frontend", "front-end", "front end"],
  ["backend", "back-end", "back end"],
  ["fullstack", "full-stack", "full stack"],
  ["devops", "site reliability", "platform engineer"],
  ["nurse", "rn", "registered nurse"],
  ["customer support", "customer service", "customer success"],
  ["recruiter", "talent acquisition"],
  ["salesperson", "sales representative", "account executive"],
];

const MAX_VARIANTS = 14;

/**
 * Other ways a job is titled: "Senior Software Engineer" also reads "Sr Software Developer".
 * The wanted title comes first, then each swap of one phrase for a same-meaning one. Capped so
 * one title can't blow up into dozens of searches.
 */
export function titleVariants(title: string): string[] {
  const base = title.trim().replace(/\s+/g, " ");
  const out = [base];
  const seen = new Set([base.toLowerCase()]);
  // Two rounds, so "Senior Engineer" can become "Sr Developer" (one swap in each word).
  for (let round = 0; round < 2; round++) {
    for (const current of [...out]) {
      for (const row of SYNONYMS) {
        for (const from of row) {
          if (!hasPhrase(current, from)) continue;
          for (const to of row) {
            if (to === from) continue;
            const pattern = new RegExp(`(^|[^a-z0-9])(${escape(from).replace(/\s+/g, "\\s+")})(?![a-z0-9])`, "i");
            const swapped = current.replace(pattern, (_m, lead: string, word: string) => lead + (/[A-Z]/.test(word[0]) ? to[0].toUpperCase() + to.slice(1) : to));
            const k = swapped.toLowerCase();
            if (!seen.has(k) && out.length < MAX_VARIANTS) {
              seen.add(k);
              out.push(swapped);
            }
          }
        }
      }
    }
  }
  return out;
}

/** Every wanted title plus its variants, the wanted ones first and no repeats. */
export function expandTitles(titles: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const group of [titles.map((t) => [t]), titles.map(titleVariants)].map((g) => g.flat())) {
    for (const t of group) {
      const k = t.toLowerCase();
      if (t && !seen.has(k)) {
        seen.add(k);
        out.push(t);
      }
    }
  }
  return out;
}

/** The parts of "Chicago, IL" worth looking for in a job's location: "Chicago" and "IL". */
function placeParts(location: string): string[] {
  return location
    .split(/[,;/]+/)
    .map((p) => p.trim())
    .filter((p) => p.length >= 2 && !/^remote$/i.test(p));
}

export function locationMatches(job: JobListing, criteria: SearchCriteria): boolean {
  if (criteria.remote === "only") return job.remote;
  const parts = placeParts(criteria.location);
  // The first part ("Chicago") is what counts; the state or country only helps when it's alone.
  const here = parts.length === 0 || hasPhrase(job.location, parts[0]);
  if (criteria.remote === "exclude") {
    // A job that's remote but also lists the place (a hybrid office) still counts.
    return parts.length ? here : !job.remote || /\b(hybrid|office|on-?site)\b/i.test(job.location);
  }
  return here || job.remote;
}

/** True when the posting gives no usable date, so there's no telling how old it is. */
export function isUndated(job: JobListing): boolean {
  return daysAgo(job.postedAt) === null;
}

export function daysAgo(iso: string, now: Date = new Date()): number | null {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  return Number.isNaN(t) ? null : Math.floor((now.getTime() - t) / 86_400_000);
}

/** The job with its matched keywords filled in, or null when it doesn't fit the criteria. */
export function matchJob(job: JobListing, criteria: SearchCriteria, now: Date = new Date()): JobListing | null {
  if (criteria.titles.length && !expandTitles(criteria.titles).some((t) => titleMatches(job.title, t))) return null;
  const head = `${job.title} ${job.company}`;
  if (criteria.exclude.some((x) => hasPhrase(head, x))) return null;
  if (!locationMatches(job, criteria)) return null;
  if (criteria.maxAgeDays > 0) {
    const age = daysAgo(job.postedAt, now);
    // Undated jobs stay in (hiding them would lose real openings) but are flagged and ranked
    // below dated ones, rather than being passed off as fresh.
    if (age !== null && age > criteria.maxAgeDays) return null;
  }
  if (criteria.minSalary > 0) {
    if (job.salaryMax === undefined) {
      if (criteria.requireSalary) return null;
    } else if (job.salaryMax < criteria.minSalary) return null;
  }
  const body = `${job.title}\n${job.description}`;
  const matchedKeywords = criteria.keywords.filter((k) => hasPhrase(body, k));
  if (criteria.keywords.length && !matchedKeywords.length) return null;
  return { ...job, matchedKeywords };
}

/**
 * The matching jobs, best first: more keyword matches, then newest. The same job posted on two
 * sources (same title and company) appears once.
 */
export function filterJobs(jobs: JobListing[], criteria: SearchCriteria, now: Date = new Date()): JobListing[] {
  const matched = jobs.map((j) => matchJob(j, criteria, now)).filter((j): j is JobListing => j !== null);
  matched.sort(
    (a, b) =>
      b.matchedKeywords.length - a.matchedKeywords.length ||
      Number(isUndated(a)) - Number(isUndated(b)) ||
      (b.postedAt || "").localeCompare(a.postedAt || ""),
  );
  const seen = new Set<string>();
  return matched.filter((j) => {
    const key = dedupeKey(j);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

const TITLE_WORDS: Record<string, string> = {
  sr: "senior",
  jr: "junior",
  mgr: "manager",
  eng: "engineer",
  engr: "engineer",
  dev: "developer",
  assoc: "associate",
  asst: "assistant",
  admin: "administrator",
  coord: "coordinator",
  rep: "representative",
  vp: "vice president",
  swe: "software engineer",
};
const COMPANY_SUFFIX = /\b(inc|incorporated|llc|ltd|limited|corp|corporation|co|company|gmbh|plc)\b/g;

/**
 * What makes two postings "the same job": the title with abbreviations spelled out ("Sr." and
 * "Senior"), punctuation, filler words, and any "(Remote)" note dropped and the words put in
 * order, plus the company without "Inc." or "LLC". So "Sr. Data Analyst (Remote)" at "Acme, Inc."
 * matches "Senior Data Analyst" at "Acme".
 */
export function dedupeKey(job: JobListing): string {
  const title = job.title
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((w) => w && !FILLER.has(w))
    .flatMap((w) => (TITLE_WORDS[w] ?? w).split(" "))
    .sort()
    .join(" ");
  const company = job.company.toLowerCase().replace(COMPANY_SUFFIX, " ").replace(/[^a-z0-9]+/g, "");
  return `${title}|${company}`;
}

/** Keeps only well-formed criteria, so a bad request or old saved value can't break a search. */
export function cleanCriteria(raw: unknown): SearchCriteria {
  const r = (raw && typeof raw === "object" ? raw : {}) as Obj;
  const terms = (v: unknown) =>
    (Array.isArray(v) ? v : [])
      .map((t) => str(t).slice(0, 80))
      .filter(Boolean)
      .slice(0, MAX_TERMS);
  const remote = str(r.remote);
  const age = Number(r.maxAgeDays);
  const pay = Number(r.minSalary);
  return {
    titles: terms(r.titles),
    location: str(r.location).slice(0, 100),
    remote: remote === "only" || remote === "exclude" ? remote : "include",
    keywords: terms(r.keywords),
    exclude: terms(r.exclude),
    maxAgeDays: Number.isFinite(age) && age >= 0 ? Math.min(Math.round(age), 365) : 30,
    minSalary: Number.isFinite(pay) && pay > 0 ? Math.min(Math.round(pay), 1_000_000) : 0,
    requireSalary: r.requireSalary === true,
  };
}

export function cleanBoards(raw: unknown): Board[] {
  const seen = new Set<string>();
  return (Array.isArray(raw) ? raw : [])
    .map((b) => {
      const o = (b && typeof b === "object" ? b : {}) as Obj;
      const ats = str(o.ats) as Ats;
      const slug = str(o.slug).toLowerCase();
      if (!(ats in ATS_LABELS) || !isValidSlug(slug)) return null;
      return { ats, slug, name: str(o.name).slice(0, 80) || nameFromSlug(slug) };
    })
    .filter((b): b is Board => {
      if (!b || seen.has(boardKey(b))) return false;
      seen.add(boardKey(b));
      return true;
    })
    .slice(0, MAX_BOARDS);
}

/** What goes in the Tailor page's job posting box, the same layout a read link gets. */
export function listingPostingText(job: JobListing): string {
  const head = [job.title, job.company && `Company: ${job.company}`, job.location && `Location: ${job.location}`, `Link: ${job.url}`];
  return `${head.filter(Boolean).join("\n")}\n\n${job.description.replace(/…$/, "")}`.trim();
}
