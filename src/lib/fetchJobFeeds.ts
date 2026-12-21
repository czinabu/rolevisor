import "server-only";

import {
  ATS_LABELS,
  EMPTY_CRITERIA,
  FEEDS,
  KEYED_FEEDS,
  MAX_RESULTS,
  filterJobs,
  matchJob,
  readAdzuna,
  readArbeitnow,
  readAshby,
  readGreenhouse,
  readHimalayas,
  readJobicy,
  readLever,
  expandTitles,
  readRecruitee,
  readRemoteOk,
  readRemotive,
  readSmartRecruiters,
  readTheMuse,
  readUsaJobs,
  readWorkable,
  readWorkday,
  smartRecruitersDetails,
  workdayDetails,
  workdayHost,
  workdayParts,
  type Board,
  type SearchCriteria,
  type FeedId,
  type KeyedFeedId,
  type JobListing,
  type SearchRequest,
  type SearchResult,
  type SourceStatus,
} from "./jobSearch";

// Fetches openings for the Job search page. Every address here is a fixed public API host, with
// only a checked board name or an encoded search term in it, so a request can't be pointed at
// anything else. Answers are cached for a while so opening the page again doesn't hit the
// sources again; nothing runs in the background.

const TIMEOUT_MS = 10_000;
const MAX_BYTES = 20 * 1024 * 1024;
const BOARD_CACHE_SECONDS = 15 * 60;
const FEED_CACHE_SECONDS = 60 * 60;
/** The feeds search by one term at a time, so each title (and its variants) is its own request. */
const FEED_TERMS = 12;
/** Workday hands out 20 jobs a page; this many pages per search term. */
const WORKDAY_PAGES = 3;
const WORKDAY_PAGE_SIZE = 20;
/** SmartRecruiters hands out up to 100 a page; this many pages per search term. */
const SMARTRECRUITERS_PAGES = 2;
/**
 * Workday and SmartRecruiters lists have no descriptions, so each job that fits the rest of the
 * search gets its own request, for at most this many per board (newest first).
 */
const DETAILS_PER_BOARD = 20;

const HEADERS = { Accept: "application/json", "User-Agent": "Rolevisor job search (+https://rolevisor.vercel.app)" };

export class SourceError extends Error {}

export async function getJson(url: string, cacheSeconds: number, post?: unknown, extraHeaders?: Record<string, string>): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(url, {
      headers: { ...HEADERS, ...(post === undefined ? {} : { "Content-Type": "application/json" }), ...extraHeaders },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      ...(post === undefined ? { next: { revalidate: cacheSeconds } } : { method: "POST", body: JSON.stringify(post) }),
    } as RequestInit);
  } catch (error) {
    throw new SourceError(error instanceof Error && error.name === "TimeoutError" ? "took too long to answer" : "couldn't be reached");
  }
  if (res.status === 404) throw new SourceError("wasn't found (the board name may be wrong, or the company moved)");
  if (res.status === 429) throw new SourceError("is busy right now; try again in a few minutes");
  if (!res.ok) throw new SourceError(`answered with an error (${res.status})`);
  if (Number(res.headers.get("content-length") ?? 0) > MAX_BYTES) throw new SourceError("sent too much to read");
  const text = await res.text();
  if (text.length > MAX_BYTES) throw new SourceError("sent too much to read");
  try {
    return JSON.parse(text);
  } catch {
    throw new SourceError("sent something that isn't a job list");
  }
}

type OneRequestAts = "greenhouse" | "lever" | "ashby" | "recruitee" | "workable";

function boardUrl(b: Board & { ats: OneRequestAts }): string {
  const slug = encodeURIComponent(b.slug);
  switch (b.ats) {
    case "greenhouse":
      return `https://boards-api.greenhouse.io/v1/boards/${slug}/jobs?content=true`;
    case "lever":
      return `https://api.lever.co/v0/postings/${slug}?mode=json`;
    case "ashby":
      return `https://api.ashbyhq.com/posting-api/job-board/${slug}`;
    case "recruitee":
      return `https://${slug}.recruitee.com/api/offers/`;
    case "workable":
      return `https://apply.workable.com/api/v1/widget/accounts/${slug}?details=true`;
  }
}

const BOARD_READERS = {
  greenhouse: readGreenhouse,
  lever: readLever,
  ashby: readAshby,
  recruitee: readRecruitee,
  workable: readWorkable,
};

/** The search terms for boards that search on their side: the first few titles, or one blank. */
const searchTerms = (titles: string[]) => (titles.length ? titles.slice(0, FEED_TERMS) : [""]);

/** Runs every request, keeping what came back; throws the first error only if all of them failed. */
async function settleAll<T>(work: Promise<T>[]): Promise<T[]> {
  const answers = await Promise.allSettled(work);
  const ok = answers.filter((a): a is PromiseFulfilledResult<Awaited<T>> => a.status === "fulfilled").map((a) => a.value);
  const failed = answers.find((a): a is PromiseRejectedResult => a.status === "rejected");
  if (failed && !ok.length) throw failed.reason;
  return ok;
}

function uniqueById(jobs: JobListing[]): JobListing[] {
  const seen = new Set<string>();
  return jobs.filter((j) => !seen.has(j.id) && (seen.add(j.id), true));
}

async function workdayList(b: Board, criteria: SearchCriteria, now: Date): Promise<JobListing[]> {
  const p = workdayParts(b.slug)!;
  const api = `${workdayHost(b)}/wday/cxs/${p.tenant}/${encodeURIComponent(p.site)}/jobs`;
  const page = async (searchText: string, offset: number) => {
    const data = await getJson(api, BOARD_CACHE_SECONDS, { appliedFacets: {}, limit: WORKDAY_PAGE_SIZE, offset, searchText });
    return { jobs: readWorkday(data, b, now), total: Number((data as { total?: unknown })?.total) || 0 };
  };
  const pages = await settleAll(
    searchTerms(criteria.titles).map(async (term) => {
      const first = await page(term, 0);
      const more = Math.min(WORKDAY_PAGES, Math.ceil(first.total / WORKDAY_PAGE_SIZE)) - 1;
      const rest = await Promise.allSettled(Array.from({ length: Math.max(more, 0) }, (_, i) => page(term, (i + 1) * WORKDAY_PAGE_SIZE)));
      return [...first.jobs, ...rest.flatMap((r) => (r.status === "fulfilled" ? r.value.jobs : []))];
    }),
  );
  return uniqueById(pages.flat());
}

async function smartRecruitersList(b: Board, criteria: SearchCriteria): Promise<JobListing[]> {
  const base = `https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(b.slug)}/postings?limit=100`;
  const pages = await settleAll(
    searchTerms(criteria.titles).flatMap((term) =>
      Array.from({ length: SMARTRECRUITERS_PAGES }, async (_, i) => {
        const url = `${base}&offset=${i * 100}${term ? `&q=${encodeURIComponent(term)}` : ""}`;
        return readSmartRecruiters(await getJson(url, BOARD_CACHE_SECONDS), b);
      }),
    ),
  );
  const jobs = uniqueById(pages.flat());
  // SmartRecruiters answers an unknown company with an empty list rather than a 404.
  if (!jobs.length && !criteria.titles.length) throw new SourceError("has no open jobs (the company name may be wrong)");
  return jobs;
}

/**
 * For boards whose list has no descriptions: keeps the jobs that fit everything but the keywords,
 * then fetches the full posting for the newest of them.
 */
async function withDetails(
  jobs: JobListing[],
  criteria: SearchCriteria,
  now: Date,
  detailUrl: (job: JobListing) => string,
  fill: (job: JobListing, data: unknown) => JobListing,
): Promise<JobListing[]> {
  const fits = jobs
    .filter((j) => matchJob(j, { ...criteria, keywords: [] }, now))
    .sort((a, b) => (b.postedAt || "").localeCompare(a.postedAt || ""))
    .slice(0, DETAILS_PER_BOARD);
  return Promise.all(
    fits.map(async (j) => {
      try {
        return fill(j, await getJson(detailUrl(j), BOARD_CACHE_SECONDS));
      } catch {
        return j;
      }
    }),
  );
}

/** Every opening on the board (or, for boards that search on their side, every match). */
async function boardJobs(b: Board, criteria: SearchCriteria, now: Date): Promise<{ jobs: JobListing[]; total: number }> {
  if (b.ats === "workday") {
    const listed = await workdayList(b, criteria, now);
    const p = workdayParts(b.slug)!;
    const jobs = await withDetails(
      listed,
      criteria,
      now,
      // The posting's link is <host>/<site><externalPath>; its record is the same path under the API.
      (j) => `${workdayHost(b)}/wday/cxs/${p.tenant}/${j.url.slice(workdayHost(b).length + 1)}`,
      workdayDetails,
    );
    return { jobs, total: listed.length };
  }
  if (b.ats === "smartrecruiters") {
    const listed = await smartRecruitersList(b, criteria);
    const jobs = await withDetails(
      listed,
      criteria,
      now,
      (j) => `https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(b.slug)}/postings/${encodeURIComponent(j.id.split(":").pop()!)}`,
      smartRecruitersDetails,
    );
    return { jobs, total: listed.length };
  }
  const jobs = BOARD_READERS[b.ats](await getJson(boardUrl(b as Board & { ats: OneRequestAts }), BOARD_CACHE_SECONDS), b);
  return { jobs, total: jobs.length };
}

async function fromBoard(b: Board, criteria: SearchCriteria, now: Date): Promise<{ jobs: JobListing[]; status: SourceStatus }> {
  const name = `${b.name} (${ATS_LABELS[b.ats]})`;
  try {
    const { jobs, total } = await boardJobs(b, criteria, now);
    return { jobs, status: { name, ok: true, total } };
  } catch (error) {
    return { jobs: [], status: { name, ok: false, total: 0, error: error instanceof SourceError ? error.message : "couldn't be read" } };
  }
}

function feedUrls(feed: FeedId, titles: string[]): string[] {
  // With no titles, one general request: the newest openings.
  const terms = titles.length ? expandTitles(titles).slice(0, FEED_TERMS) : [""];
  const q = (t: string) => encodeURIComponent(t);
  switch (feed) {
    case "remotive":
      return terms.map((t) => `https://remotive.com/api/remote-jobs?limit=100${t ? `&search=${q(t)}` : ""}`);
    case "jobicy":
      return terms.map((t) => `https://jobicy.com/api/v2/remote-jobs?count=50${t ? `&tag=${q(t)}` : ""}`);
    case "himalayas":
      return terms.map((t) => (t ? `https://himalayas.app/jobs/api/search?q=${q(t)}` : "https://himalayas.app/jobs/api?limit=20"));
    // These can't search by word, so one fresh batch comes back and the page's own filter narrows it.
    case "arbeitnow":
      return ["https://www.arbeitnow.com/api/job-board-api"];
    case "remoteok":
      return ["https://remoteok.com/api"];
    case "themuse":
      return [0, 1, 2].map((p) => `https://www.themuse.com/api/public/jobs?page=${p}`);
  }
}

const FEED_READERS = {
  remotive: readRemotive,
  jobicy: readJobicy,
  arbeitnow: readArbeitnow,
  himalayas: readHimalayas,
  remoteok: readRemoteOk,
  themuse: readTheMuse,
};

async function fromFeed(feed: FeedId, titles: string[]): Promise<{ jobs: JobListing[]; status: SourceStatus }> {
  const name = FEEDS[feed].label;
  const read = FEED_READERS[feed];
  const answers = await Promise.allSettled(feedUrls(feed, titles).map((u) => getJson(u, FEED_CACHE_SECONDS)));
  const jobs = answers.flatMap((a) => (a.status === "fulfilled" ? read(a.value) : []));
  const failed = answers.find((a): a is PromiseRejectedResult => a.status === "rejected");
  if (failed && !answers.some((a) => a.status === "fulfilled")) {
    return {
      jobs: [],
      status: { name, ok: false, total: 0, error: failed.reason instanceof SourceError ? failed.reason.message : "couldn't be read" },
    };
  }
  return { jobs, status: { name, ok: true, total: jobs.length } };
}

/**
 * Feeds that need a free key, read from the server's environment. A feed whose key isn't set is
 * left out entirely (not an error), so the page works the same with or without them.
 *   Adzuna:  ADZUNA_APP_ID and ADZUNA_APP_KEY (optional ADZUNA_COUNTRY, a two-letter code, default "us")
 *   USAJOBS: USAJOBS_API_KEY and USAJOBS_EMAIL (USAJOBS asks for the email in the request)
 */
function keyedRequests(feed: KeyedFeedId, criteria: SearchCriteria): { urls: string[]; headers?: Record<string, string> } | null {
  const terms = criteria.titles.length ? expandTitles(criteria.titles).slice(0, FEED_TERMS) : [""];
  const q = encodeURIComponent;
  if (feed === "adzuna") {
    const id = process.env.ADZUNA_APP_ID?.trim();
    const key = process.env.ADZUNA_APP_KEY?.trim();
    if (!id || !key) return null;
    const country = /^[a-z]{2}$/i.test(process.env.ADZUNA_COUNTRY?.trim() ?? "") ? process.env.ADZUNA_COUNTRY!.trim().toLowerCase() : "us";
    const days = criteria.maxAgeDays > 0 ? `&max_days_old=${Math.min(criteria.maxAgeDays, 365)}` : "";
    const where = criteria.location ? `&where=${q(criteria.location)}` : "";
    return {
      urls: terms.map(
        (t) =>
          `https://api.adzuna.com/v1/api/jobs/${country}/search/1?app_id=${q(id)}&app_key=${q(key)}&results_per_page=50&content-type=application/json${t ? `&what=${q(t)}` : ""}${where}${days}`,
      ),
    };
  }
  const key = process.env.USAJOBS_API_KEY?.trim();
  const email = process.env.USAJOBS_EMAIL?.trim();
  if (!key || !email) return null;
  const days = criteria.maxAgeDays > 0 ? `&DatePosted=${Math.min(criteria.maxAgeDays, 60)}` : "";
  const where = criteria.location ? `&LocationName=${q(criteria.location)}` : "";
  return {
    urls: terms.map((t) => `https://data.usajobs.gov/api/search?ResultsPerPage=50${t ? `&Keyword=${q(t)}` : ""}${where}${days}`),
    headers: { Host: "data.usajobs.gov", "User-Agent": email, "Authorization-Key": key },
  };
}

const KEYED_READERS = { adzuna: readAdzuna, usajobs: readUsaJobs };

async function fromKeyedFeed(feed: KeyedFeedId, criteria: SearchCriteria): Promise<{ jobs: JobListing[]; status: SourceStatus } | null> {
  const request = keyedRequests(feed, criteria);
  if (!request) return null;
  const name = KEYED_FEEDS[feed].label;
  const answers = await Promise.allSettled(request.urls.map((u) => getJson(u, FEED_CACHE_SECONDS, undefined, request.headers)));
  const jobs = answers.flatMap((a) => (a.status === "fulfilled" ? KEYED_READERS[feed](a.value) : []));
  const failed = answers.find((a): a is PromiseRejectedResult => a.status === "rejected");
  if (failed && !answers.some((a) => a.status === "fulfilled")) {
    // The error text never includes the address, so a key can't leak into the page.
    return { jobs: [], status: { name, ok: false, total: 0, error: failed.reason instanceof SourceError ? failed.reason.message : "couldn't be read" } };
  }
  return { jobs, status: { name, ok: true, total: jobs.length } };
}

/** Pulls every chosen source at once and returns the openings that fit, best first. */
export async function searchJobs({ criteria, boards, feeds }: SearchRequest, now: Date = new Date()): Promise<SearchResult> {
  const results = await Promise.all([
    ...boards.map((b) => fromBoard(b, criteria, now)),
    ...feeds.map((f) => fromFeed(f, criteria.titles)),
    ...(["adzuna", "usajobs"] as const).map((f) => fromKeyedFeed(f, criteria)),
  ]).then((all) => all.filter((r): r is NonNullable<typeof r> => r !== null));
  const all = results.flatMap((r) => r.jobs);
  const matched = filterJobs(all, criteria, now);
  return { jobs: matched.slice(0, MAX_RESULTS), sources: results.map((r) => r.status), matched: matched.length };
}

/**
 * Whether each board exists and how many openings it has, in the order given. Used to check
 * the companies a model suggested before they go on the person's list.
 */
export async function checkBoards(boards: Board[]): Promise<SourceStatus[]> {
  // Only existence and counts matter here, so a title nothing matches keeps Workday and
  // SmartRecruiters from fetching a description for every job.
  const none: SearchCriteria = { ...EMPTY_CRITERIA, titles: ["zzzqxnomatch"] };
  const now = new Date();
  return (await Promise.all(boards.map((b) => fromBoard(b, none, now)))).map((r) => r.status);
}
