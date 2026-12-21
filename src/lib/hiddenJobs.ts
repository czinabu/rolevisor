/** Jobs a person marked "Not interested", remembered in this browser so they stay hidden in later searches. */

export const HIDDEN_JOBS_KEY = "job-helper:job-hidden";

const MAX_KEPT = 500;

export interface HiddenJob {
  title: string;
  company: string;
  hiddenAt: number;
}

export interface HiddenJobs {
  /** Job id to what's needed to list it again, so it can be restored even when a search no longer returns it. */
  hidden: Record<string, HiddenJob>;
}

export const EMPTY_HIDDEN: HiddenJobs = { hidden: {} };

export function hideJob(
  prev: HiddenJobs,
  job: { id: string; title: string; company: string },
  now: number = Date.now(),
): HiddenJobs {
  const hidden = { ...prev.hidden, [job.id]: { title: job.title, company: job.company, hiddenAt: now } };
  const entries = Object.entries(hidden);
  if (entries.length > MAX_KEPT) {
    entries.sort((a, b) => b[1].hiddenAt - a[1].hiddenAt);
    return { hidden: Object.fromEntries(entries.slice(0, MAX_KEPT)) };
  }
  return { hidden };
}

export function unhideJob(prev: HiddenJobs, id: string): HiddenJobs {
  const { [id]: _removed, ...rest } = prev.hidden;
  void _removed;
  return { hidden: rest };
}

/** Hidden jobs, most recently hidden first. */
export function hiddenList(prev: HiddenJobs): ({ id: string } & HiddenJob)[] {
  return Object.entries(prev.hidden)
    .map(([id, j]) => ({ id, ...j }))
    .sort((a, b) => b.hiddenAt - a.hiddenAt);
}
