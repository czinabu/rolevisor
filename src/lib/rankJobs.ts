import { matchKeywords } from "./keywordMatch";
import { listingPostingText, type JobListing } from "./jobSearch";

export interface RankedJob {
  job: JobListing;
  /** 0 to 100 keyword match against the resume, or null when the posting had no recognizable skills. */
  score: number | null;
  /** The posting's keywords the resume is missing, heaviest first. */
  missing: string[];
}

/** Scores every listing against the resume, in the browser. The resume is never sent anywhere. */
export function scoreJobs(jobs: JobListing[], resume: string): RankedJob[] {
  return jobs.map((job) => {
    const m = matchKeywords(resume, listingPostingText(job));
    const missing = [...m.missing].sort((a, b) => b.weight - a.weight).map((k) => k.keyword);
    return { job, score: m.score, missing: missing.slice(0, 5) };
  });
}

/** Best fit first. Jobs with no score go last; ties keep their original (newest first) order. */
export function sortByFit(ranked: RankedJob[]): RankedJob[] {
  return ranked
    .map((r, i) => ({ r, i }))
    .sort((a, b) => (b.r.score ?? -1) - (a.r.score ?? -1) || a.i - b.i)
    .map((x) => x.r);
}
