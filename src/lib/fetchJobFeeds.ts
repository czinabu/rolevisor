import "server-only";

import {
  ATS_LABELS,
  FEEDS,
  MAX_RESULTS,
  filterJobs,
  readArbeitnow,
  readAshby,
  readGreenhouse,
  readHimalayas,
  readJobicy,
  readLever,
  readRemoteOk,
  readRemotive,
  expandTitles,
  readTheMuse,
  type Board,
  type FeedId,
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

const HEADERS = { Accept: "application/json", "User-Agent": "Rolevisor job search (+https://rolevisor.vercel.app)" };

class SourceError extends Error {}

async function getJson(url: string, cacheSeconds: number): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(url, {
      headers: HEADERS,
      signal: AbortSignal.timeout(TIMEOUT_MS),
      next: { revalidate: cacheSeconds },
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

function boardUrl(b: Board): string {
  const slug = encodeURIComponent(b.slug);
  switch (b.ats) {
    case "greenhouse":
      return `https://boards-api.greenhouse.io/v1/boards/${slug}/jobs?content=true`;
    case "lever":
      return `https://api.lever.co/v0/postings/${slug}?mode=json`;
    case "ashby":
      return `https://api.ashbyhq.com/posting-api/job-board/${slug}`;
  }
}

const BOARD_READERS = { greenhouse: readGreenhouse, lever: readLever, ashby: readAshby };

async function fromBoard(b: Board): Promise<{ jobs: JobListing[]; status: SourceStatus }> {
  const name = `${b.name} (${ATS_LABELS[b.ats]})`;
  try {
    const jobs = BOARD_READERS[b.ats](await getJson(boardUrl(b), BOARD_CACHE_SECONDS), b);
    return { jobs, status: { name, ok: true, total: jobs.length } };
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

/** Pulls every chosen source at once and returns the openings that fit, best first. */
export async function searchJobs({ criteria, boards, feeds }: SearchRequest, now: Date = new Date()): Promise<SearchResult> {
  const results = await Promise.all([
    ...boards.map(fromBoard),
    ...feeds.map((f) => fromFeed(f, criteria.titles)),
  ]);
  const all = results.flatMap((r) => r.jobs);
  const matched = filterJobs(all, criteria, now);
  return { jobs: matched.slice(0, MAX_RESULTS), sources: results.map((r) => r.status), matched: matched.length };
}

/**
 * Whether each board exists and how many openings it has, in the order given. Used to check
 * the companies a model suggested before they go on the person's list.
 */
export async function checkBoards(boards: Board[]): Promise<SourceStatus[]> {
  return (await Promise.all(boards.map(fromBoard))).map((r) => r.status);
}
