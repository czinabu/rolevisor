// Live job openings for the Job search page. The fetching happens on the Rolevisor server
// (src/app/api/job-search/route.ts, via src/lib/fetchJobFeeds.ts) because browsers can't read
// other sites' APIs. This file is the plain part, shared by the page and the server: the types,
// the readers that turn each source's answer into listings, and the criteria filter. It has no
// network, so it can be tested on its own.
//
// Sources are public APIs only: company job boards on Greenhouse, Lever, Ashby, Workday,
// SmartRecruiters, Recruitee, and Workable, plus the keyless remote-job feeds from Remotive and
// Jobicy. No LinkedIn or Indeed scraping.

import { decodeEntities, htmlToText } from "./jobLink";

export type Ats = "greenhouse" | "lever" | "ashby" | "workday" | "smartrecruiters" | "recruitee" | "workable";

/** A company's job board on an applicant tracking system, like Greenhouse's "stripe". */
export interface Board {
  ats: Ats;
  /**
   * The board's name on its system. Workday boards need three parts, so theirs is
   * "<tenant>.<data center>/<site>", like "nvidia.wd5/NVIDIAExternalCareerSite".
   */
  slug: string;
  /** The company's name as people know it. */
  name: string;
}

export type FeedId = "remotive" | "jobicy";

export const FEEDS: Record<FeedId, { label: string; site: string }> = {
  remotive: { label: "Remotive", site: "https://remotive.com" },
  jobicy: { label: "Jobicy", site: "https://jobicy.com" },
};

export const ATS_LABELS: Record<Ats, string> = {
  greenhouse: "Greenhouse",
  lever: "Lever",
  ashby: "Ashby",
  workday: "Workday",
  smartrecruiters: "SmartRecruiters",
  recruitee: "Recruitee",
  workable: "Workable",
};

/** Systems whose board names are case-sensitive, so they're kept as written. */
const KEEPS_CASE: ReadonlySet<Ats> = new Set(["workday", "smartrecruiters"]);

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
};

/**
 * A starter list of well-known companies whose boards are public. People can remove these and
 * add their own by name or from a careers link on any of the systems in ATS_LABELS.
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
// Recruitee boards are subdomains, so theirs can't have dots or underscores.
const SUBDOMAIN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;
// "<tenant>.wd<n>/<site>": the tenant and data center become the host, so both are strict.
const WORKDAY = /^([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)\.(wd\d{1,3})\/([a-z0-9][a-z0-9_-]{0,79})$/i;

export function isValidSlug(slug: string, ats?: Ats): boolean {
  if (ats === "workday") return WORKDAY.test(slug);
  if (ats === "recruitee") return SUBDOMAIN.test(slug);
  return SLUG.test(slug);
}

/** The parts of a Workday board's slug, or null when it isn't one. */
export function workdayParts(slug: string): { tenant: string; dc: string; site: string } | null {
  const m = slug.match(WORKDAY);
  return m ? { tenant: m[1].toLowerCase(), dc: m[2].toLowerCase(), site: m[3] } : null;
}

function makeBoard(ats: Ats, rawSlug: string, name?: string): Board | null {
  if (!isValidSlug(rawSlug, ats)) return null;
  const slug = KEEPS_CASE.has(ats) ? rawSlug : rawSlug.toLowerCase();
  return { ats, slug, name: name || nameFromSlug(ats === "workday" ? slug.split(".")[0] : slug) };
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
 * jobs.ashbyhq.com/acme, acme.wd5.myworkdayjobs.com/en-US/Careers, wd5.myworkdaysite.com/
 * recruiting/acme/Careers, jobs.smartrecruiters.com/Acme, acme.recruitee.com, and
 * apply.workable.com/acme, with or without https:// and a job id.
 */
export function boardFromLink(input: string): Board | null {
  const text = input.trim();
  const short = text.match(/^(greenhouse|lever|ashby|smartrecruiters|recruitee|workable)\s*:\s*([^\s/]+)$/i);
  if (short) return makeBoard(short[1].toLowerCase() as Ats, short[2]);
  const shortWorkday = text.match(/^workday\s*:\s*(\S+)$/i);
  if (shortWorkday) return makeBoard("workday", shortWorkday[1]);
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  const parts = url.pathname.split("/").filter(Boolean);
  const first = parts[0] ?? "";
  const other = boardFromOtherHost(host, parts);
  if (other !== undefined) return other;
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

const LOCALE = /^[a-z]{2}(-[a-z]{2,4})?$/i;

/** Workday, SmartRecruiters, Recruitee, and Workable links; undefined when the host is none of them. */
function boardFromOtherHost(host: string, parts: string[]): Board | null | undefined {
  // acme.wd5.myworkdayjobs.com/en-US/Careers/job/... or .../wday/cxs/acme/Careers/jobs
  const wd = host.match(/^([a-z0-9-]+)\.(wd\d{1,3})\.myworkdayjobs\.com$/);
  if (wd) {
    const site = parts[0] === "wday" ? parts[3] : LOCALE.test(parts[0] ?? "") ? parts[1] : parts[0];
    return site ? makeBoard("workday", `${wd[1]}.${wd[2]}/${site}`) : null;
  }
  // wd5.myworkdaysite.com/en-US/recruiting/acme/Careers
  const wdSite = host.match(/^(wd\d{1,3})\.myworkdaysite\.com$/);
  if (wdSite) {
    const i = parts.indexOf("recruiting");
    return i >= 0 && parts[i + 1] && parts[i + 2] ? makeBoard("workday", `${parts[i + 1]}.${wdSite[1]}/${parts[i + 2]}`) : null;
  }
  if (host === "jobs.smartrecruiters.com" || host === "careers.smartrecruiters.com") {
    return parts[0] ? makeBoard("smartrecruiters", parts[0]) : null;
  }
  const rec = host.match(/^([a-z0-9-]+)\.recruitee\.com$/);
  if (rec) return rec[1] === "www" || rec[1] === "api" ? null : makeBoard("recruitee", rec[1]);
  if (host === "apply.workable.com") {
    return parts[0] && parts[0] !== "j" && parts[0] !== "api" ? makeBoard("workable", parts[0]) : null;
  }
  const wk = host.match(/^([a-z0-9-]+)\.workable\.com$/);
  if (wk && wk[1] !== "www" && wk[1] !== "apply") return makeBoard("workable", wk[1]);
  return undefined;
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

function listing(partial: Omit<JobListing, "matchedKeywords" | "remote" | "description"> & { description: string; remote?: boolean }): JobListing | null {
  if (!partial.title || !partial.url || !/^https?:\/\//i.test(partial.url)) return null;
  return {
    ...partial,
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

/** "Posted 3 Days Ago", "Posted Yesterday", "Posted 30+ Days Ago": Workday's only date in its list. */
export function workdayPostedOn(text: string, now: Date = new Date()): string {
  const t = text.toLowerCase();
  let days: number | null = null;
  if (/\btoday\b/.test(t)) days = 0;
  else if (/\byesterday\b/.test(t)) days = 1;
  else {
    const m = t.match(/(\d+)\+?\s*days?\s+ago/);
    if (m) days = Number(m[1]);
  }
  return days === null ? "" : new Date(now.getTime() - days * 86_400_000).toISOString();
}

/** The Workday host a board's job API and postings live on. */
export function workdayHost(board: Board): string {
  const p = workdayParts(board.slug);
  return p ? `https://${p.tenant}.${p.dc}.myworkdayjobs.com` : "";
}

/**
 * POST <host>/wday/cxs/<tenant>/<site>/jobs. The list has no description; workdayDetails fills
 * it in from each job's own record.
 */
export function readWorkday(data: unknown, board: Board, now: Date = new Date()): JobListing[] {
  const p = workdayParts(board.slug);
  if (!p) return [];
  const host = workdayHost(board);
  return arr((data as Obj)?.jobPostings)
    .map((j) => {
      const path = str(j.externalPath);
      if (!path.startsWith("/")) return null;
      const req = Array.isArray(j.bulletFields) ? str(j.bulletFields[0]) : "";
      return listing({
        id: `workday:${board.slug.toLowerCase()}:${req || path}`,
        title: str(j.title),
        company: board.name,
        location: str(j.locationsText),
        url: `${host}/${p.site}${path}`,
        postedAt: workdayPostedOn(str(j.postedOn), now),
        source: "Workday",
        description: "",
      });
    })
    .filter((j): j is JobListing => j !== null);
}

/** GET <host>/wday/cxs/<tenant>/<site><externalPath>: one Workday job's full record. */
export function workdayDetails(job: JobListing, data: unknown): JobListing {
  const info = ((data as Obj)?.jobPostingInfo ?? {}) as Obj;
  const description = htmlToText(str(info.jobDescription));
  const remoteType = str(info.remoteType);
  return {
    ...job,
    description: description ? cut(description) : job.description,
    location: job.location.match(/^\d+ locations?$/i) && str(info.location) ? str(info.location) : job.location,
    remote: job.remote || /remote/i.test(remoteType),
    postedAt: isoDate(info.startDate) || job.postedAt,
  };
}

/** api.smartrecruiters.com/v1/companies/<id>/postings. The list has no description. */
export function readSmartRecruiters(data: unknown, board: Board): JobListing[] {
  return arr((data as Obj)?.content)
    .map((j) => {
      const loc = (j.location ?? {}) as Obj;
      const place = str(loc.fullLocation) || [str(loc.city), str(loc.region), str(loc.country).toUpperCase()].filter(Boolean).join(", ");
      const remote = loc.remote === true;
      return listing({
        id: `smartrecruiters:${board.slug.toLowerCase()}:${str(j.id)}`,
        title: str(j.name),
        company: str((j.company as Obj | undefined)?.name) || board.name,
        location: remote && !REMOTE_WORDS.test(place) ? [place, "Remote"].filter(Boolean).join(" · ") : place,
        remote,
        url: `https://jobs.smartrecruiters.com/${encodeURIComponent(board.slug)}/${encodeURIComponent(str(j.id))}`,
        postedAt: isoDate(j.releasedDate),
        source: "SmartRecruiters",
        description: "",
      });
    })
    .filter((j): j is JobListing => j !== null);
}

/** api.smartrecruiters.com/v1/companies/<id>/postings/<postingId>: one job's full ad. */
export function smartRecruitersDetails(job: JobListing, data: unknown): JobListing {
  const sections = (((data as Obj)?.jobAd as Obj | undefined)?.sections ?? {}) as Obj;
  const text = ["jobDescription", "qualifications", "additionalInformation", "companyDescription"]
    .map((k) => {
      const sec = (sections[k] ?? {}) as Obj;
      const body = htmlToText(str(sec.text));
      return body ? `${str(sec.title)}\n${body}`.trim() : "";
    })
    .filter(Boolean)
    .join("\n\n");
  const url = str((data as Obj)?.postingUrl);
  return { ...job, description: text ? cut(text) : job.description, url: /^https:\/\//.test(url) ? url : job.url };
}

/** <slug>.recruitee.com/api/offers/ */
export function readRecruitee(data: unknown, board: Board): JobListing[] {
  return arr((data as Obj)?.offers)
    .filter((j) => !j.status || str(j.status) === "published")
    .map((j) => {
      const place = str(j.location) || [str(j.city), str(j.country)].filter(Boolean).join(", ");
      return listing({
        id: `recruitee:${board.slug}:${str(j.id) || str(j.slug)}`,
        title: str(j.title),
        company: str(j.company_name) || board.name,
        location: j.remote === true && !REMOTE_WORDS.test(place) ? [place, "Remote"].filter(Boolean).join(" · ") : place,
        remote: j.remote === true,
        url: str(j.careers_url) || `https://${board.slug}.recruitee.com/o/${encodeURIComponent(str(j.slug))}`,
        postedAt: isoDate(str(j.published_at).replace(" UTC", "Z").replace(" ", "T") || j.created_at),
        source: "Recruitee",
        description: [htmlToText(str(j.description)), htmlToText(str(j.requirements))].filter(Boolean).join("\n\n"),
      });
    })
    .filter((j): j is JobListing => j !== null);
}

/** apply.workable.com/api/v1/widget/accounts/<slug>?details=true */
export function readWorkable(data: unknown, board: Board): JobListing[] {
  const company = str((data as Obj)?.name) || board.name;
  // The public widget lists published jobs only. Its "state" is a job's US state, not a status.
  return arr((data as Obj)?.jobs)
    .map((j) => {
      const locs = arr(j.locations).filter((l) => l.hidden !== true);
      const places = (locs.length ? locs : [j]).map((l) =>
        [str(l.city), str(l.region) || str(l.state), str(l.country) || str(l.country_name)].filter(Boolean).join(", "),
      );
      const remote = j.telecommuting === true || str(j.workplace_type) === "remote";
      const place = [...new Set(places.filter(Boolean))].slice(0, 3).join("; ");
      const shortcode = str(j.shortcode);
      return listing({
        id: `workable:${board.slug}:${shortcode || str(j.id)}`,
        title: str(j.title),
        company,
        location: remote && !REMOTE_WORDS.test(place) ? [place, "Remote"].filter(Boolean).join(" · ") : place,
        remote,
        url: str(j.url) || str(j.shortlink) || (shortcode ? `https://apply.workable.com/${board.slug}/j/${shortcode}/` : ""),
        postedAt: isoDate(j.published_on || j.created_at),
        source: "Workable",
        description: htmlToText(str(j.full_description) || str(j.description)),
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
      }),
    )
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

/**
 * True when the job title has every word of the wanted title, in any order, so "Data Analyst"
 * matches "Analyst, Data Platform" and "Senior Data Analyst". Words can be a prefix, so
 * "engineer" also matches "Engineering".
 */
export function titleMatches(jobTitle: string, wanted: string): boolean {
  const words = wanted
    .toLowerCase()
    .split(/[\s,/()-]+/)
    .filter((w) => w && !FILLER.has(w));
  if (!words.length) return false;
  return words.every((w) => new RegExp(`(^|[^a-z0-9])${escape(w)}`, "i").test(jobTitle));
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

export function daysAgo(iso: string, now: Date = new Date()): number | null {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  return Number.isNaN(t) ? null : Math.floor((now.getTime() - t) / 86_400_000);
}

/** The job with its matched keywords filled in, or null when it doesn't fit the criteria. */
export function matchJob(job: JobListing, criteria: SearchCriteria, now: Date = new Date()): JobListing | null {
  if (criteria.titles.length && !criteria.titles.some((t) => titleMatches(job.title, t))) return null;
  const head = `${job.title} ${job.company}`;
  if (criteria.exclude.some((x) => hasPhrase(head, x))) return null;
  if (!locationMatches(job, criteria)) return null;
  if (criteria.maxAgeDays > 0) {
    const age = daysAgo(job.postedAt, now);
    if (age !== null && age > criteria.maxAgeDays) return null;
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
    (a, b) => b.matchedKeywords.length - a.matchedKeywords.length || (b.postedAt || "").localeCompare(a.postedAt || ""),
  );
  const seen = new Set<string>();
  return matched.filter((j) => {
    const key = `${j.title.toLowerCase().replace(/\W+/g, " ").trim()}|${j.company.toLowerCase().replace(/\W+/g, "")}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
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
  return {
    titles: terms(r.titles),
    location: str(r.location).slice(0, 100),
    remote: remote === "only" || remote === "exclude" ? remote : "include",
    keywords: terms(r.keywords),
    exclude: terms(r.exclude),
    maxAgeDays: Number.isFinite(age) && age >= 0 ? Math.min(Math.round(age), 365) : 30,
  };
}

export function cleanBoards(raw: unknown): Board[] {
  const seen = new Set<string>();
  return (Array.isArray(raw) ? raw : [])
    .map((b) => {
      const o = (b && typeof b === "object" ? b : {}) as Obj;
      const ats = str(o.ats) as Ats;
      if (!Object.hasOwn(ATS_LABELS, ats)) return null;
      return makeBoard(ats, str(o.slug), str(o.name).slice(0, 80));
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

// ---------------------------------------------------------------------------------------------
// Finding a company's board from its name

/** Systems a company's board can be found on from its name alone. Workday needs a link. */
export const NAME_LOOKUP_ATS: Ats[] = ["greenhouse", "lever", "ashby", "smartrecruiters", "recruitee", "workable"];

const COMPANY_SUFFIX = /\s+(inc|incorporated|llc|ltd|limited|corp|corporation|co|company|group|plc|gmbh|ag|sa|bv|holdings)\.?$/i;

/**
 * The board names a company most likely uses, best first: "Acme Labs, Inc." gives "acmelabs",
 * "acme-labs", "AcmeLabs" (SmartRecruiters style), and "acme". At most four.
 */
export function slugGuesses(name: string): string[] {
  const plain = name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/&/g, " and ")
    .replace(/[,.]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const core = plain.replace(COMPANY_SUFFIX, "").trim() || plain;
  const words = core.split(/[^a-z0-9]+/i).filter(Boolean);
  if (!words.length) return [];
  const guesses = [
    words.join("").toLowerCase(),
    words.join("-").toLowerCase(),
    words.map((w) => w[0].toUpperCase() + w.slice(1)).join(""),
    words.length > 1 && words[0].length >= 3 ? words[0].toLowerCase() : "",
  ];
  return [...new Set(guesses.filter((g) => g && SLUG.test(g)))].slice(0, 4);
}

export interface FoundBoard extends Board {
  /** Open jobs on the board right now. */
  jobs: number;
}

/** Puts boards whose real name shares a word with what was typed first, then the busiest. */
export function rankFoundBoards(typed: string, found: FoundBoard[]): FoundBoard[] {
  const words = new Set(typed.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 2));
  const named = (b: FoundBoard) => b.name.toLowerCase().split(/[^a-z0-9]+/).some((w) => words.has(w));
  const seen = new Set<string>();
  return [...found]
    .sort((a, b) => Number(named(b)) - Number(named(a)) || b.jobs - a.jobs)
    .filter((b) => !seen.has(boardKey(b)) && (seen.add(boardKey(b)), true));
}
