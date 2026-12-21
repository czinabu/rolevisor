/**
 * Where the job on the Tailor page came from (a Job search listing or a pasted link), so "Save to
 * log" can fill in the company, title, and link instead of asking for them again.
 */
export const JOB_SOURCE_KEY = "job-helper:job-source";

/** sessionStorage: the posting last sent from Find jobs, so Tailor can link back to the results. */
export const FROM_SEARCH_KEY = "job-helper:from-search";

export interface JobSource {
  link: string;
  company: string;
  role: string;
  /** The posting text as it was handed over. */
  jobPosting: string;
}

export function rememberJobSource(source: JobSource) {
  try {
    localStorage.setItem(JOB_SOURCE_KEY, JSON.stringify(source));
  } catch {
    // Storage can be blocked; Save to log just asks for the details instead.
  }
}

function read(): JobSource | null {
  try {
    const raw = JSON.parse(localStorage.getItem(JOB_SOURCE_KEY) ?? "null") as Partial<JobSource> | null;
    if (!raw || typeof raw !== "object") return null;
    const str = (v: unknown) => (typeof v === "string" ? v : "");
    return { link: str(raw.link), company: str(raw.company), role: str(raw.role), jobPosting: str(raw.jobPosting) };
  } catch {
    return null;
  }
}

const squash = (text: string) => text.toLowerCase().replace(/\s+/g, " ").trim();

/**
 * True when the posting on the page is still the job the source describes. Small edits (trimming
 * a menu that came along with the page) keep it; a different posting pasted in does not.
 */
export function sourceMatches(source: JobSource, posting: string): boolean {
  const now = squash(posting);
  if (!now) return false;
  if (now === squash(source.jobPosting)) return true;
  const names = [source.role, source.company].map(squash).filter(Boolean);
  return names.length > 0 && names.every((n) => now.includes(n));
}

/** The remembered source for this posting, or null if the posting has changed to another job. */
export function jobSourceFor(posting: string): JobSource | null {
  const source = read();
  return source && sourceMatches(source, posting) ? source : null;
}
