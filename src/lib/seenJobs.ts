/** Remembers which openings a person has already been shown, so a repeat visit can lead with the new ones. */

export const SEEN_JOBS_KEY = "job-helper:job-seen";

/** A gap longer than this between searches counts as a new visit. */
export const VISIT_GAP_MS = 30 * 60 * 1000;
/** Jobs not seen for this long are forgotten, which keeps storage small. */
const KEEP_MS = 90 * 24 * 60 * 60 * 1000;
const MAX_KEPT = 3000;

export interface SeenJobs {
  /** Job id to the time it first showed up in a search. */
  seen: Record<string, number>;
  /** When the last search ran. */
  lastRun: number;
  /** Jobs first seen after this are "new". It moves forward at the start of each visit. */
  baseline: number;
}

export const EMPTY_SEEN: SeenJobs = { seen: {}, lastRun: 0, baseline: 0 };

export interface SeenUpdate {
  next: SeenJobs;
  /** Ids of results the person hasn't been shown before this visit. */
  newIds: Set<string>;
  /** The very first search: nothing is flagged, since everything would be new. */
  first: boolean;
}

export function recordSearch(prev: SeenJobs, ids: string[], now: number = Date.now()): SeenUpdate {
  const first = prev.lastRun === 0;
  const baseline = first ? now : now - prev.lastRun > VISIT_GAP_MS ? prev.lastRun : prev.baseline;

  const seen: Record<string, number> = {};
  for (const [id, at] of Object.entries(prev.seen)) {
    if (now - at < KEEP_MS) seen[id] = at;
  }
  const newIds = new Set<string>();
  for (const id of ids) {
    if (!(id in seen)) seen[id] = now;
    if (!first && seen[id] > baseline) newIds.add(id);
  }

  const entries = Object.entries(seen);
  if (entries.length > MAX_KEPT) {
    entries.sort((a, b) => b[1] - a[1]);
    const kept = Object.fromEntries(entries.slice(0, MAX_KEPT));
    return { next: { seen: kept, lastRun: now, baseline }, newIds, first };
  }
  return { next: { seen, lastRun: now, baseline }, newIds, first };
}
