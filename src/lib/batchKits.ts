// Making application kits for several jobs from Job search in one go. The plain parts live here
// (grouping, the advice file, running a few at a time) so they can be tested without a model.

import { topAdvice, type ApplicationKit } from "./applicationKit";
import { guessCompany, slug } from "./companyName";
import type { JobListing } from "./jobSearch";
import { compareKeywords } from "./keywordMatch";
import { backgroundText, type Background } from "./tailor";

/** The most jobs one batch takes. Each job is three model requests. */
export const MAX_BATCH = 10;

/** Jobs made at the same time on Claude. Each runs its three requests side by side, so 2 jobs is 6 requests. */
export const CLAUDE_PARALLEL_JOBS = 2;

export type BatchStatus = "waiting" | "working" | "done" | "failed";

export interface BatchItem {
  job: JobListing;
  status: BatchStatus;
  kit?: ApplicationKit;
  /** Why the job failed, safe to show. */
  error?: string;
}

/** The company a job's files are named and grouped by. */
export function companyOf(job: Pick<JobListing, "company" | "title" | "description">): string {
  return job.company.trim() || guessCompany(`${job.title}\n${job.description}`) || "Other jobs";
}

export interface CompanyGroup {
  company: string;
  items: BatchItem[];
}

/**
 * The finished jobs, one group per company, in the order the jobs were picked. Two openings at
 * "Acme" and "Acme, Inc." land in the same group.
 */
export function groupByCompany(items: BatchItem[]): CompanyGroup[] {
  const groups = new Map<string, CompanyGroup>();
  for (const item of items) {
    if (item.status !== "done" || !item.kit) continue;
    const company = companyOf(item.job);
    const key = slug(company) || company.toLowerCase();
    const group = groups.get(key) ?? { company, items: [] };
    group.items.push(item);
    groups.set(key, group);
  }
  return [...groups.values()];
}

/**
 * Subfolder names for the jobs in one company's zip: none when it holds a single job, otherwise
 * one per job title ("data-analyst", "data-analyst-2").
 */
export function jobFolders(jobs: Pick<JobListing, "title">[]): string[] {
  if (jobs.length < 2) return jobs.map(() => "");
  const used = new Map<string, number>();
  return jobs.map((job) => {
    const base = slug(job.title) || "job";
    const n = (used.get(base) ?? 0) + 1;
    used.set(base, n);
    return n === 1 ? base : `${base}-${n}`;
  });
}

function list(heading: string, lines: string[]): string {
  return lines.length ? `${heading}\n${lines.map((l) => `- ${l}`).join("\n")}` : "";
}

/**
 * The advice for one job as a plain text file to go beside the resume and letter: fit, keyword
 * score before and after, what to do first, the full suggestions, and what changed on the resume.
 */
export function adviceText(job: JobListing, kit: ApplicationKit, originalResume: string, background: Background): string {
  const r = kit.result;
  const posting = `${job.title}\n${job.description}`;
  const change = compareKeywords(originalResume, r.tailoredResume, posting, backgroundText(background));
  const keywords =
    change.before.score === null || change.after.score === null
      ? ""
      : `Keyword match: ${change.before.score} before tailoring, ${change.after.score} after`;
  const fit = Math.max(0, Math.min(100, Math.round(r.matchScore)));
  const first = topAdvice(kit.suggestions, 3);
  const s = kit.suggestions;

  const sections = [
    [`${job.title} at ${companyOf(job)}`, job.location && `Location: ${job.location}`, `Apply here: ${job.url}`]
      .filter(Boolean)
      .join("\n"),
    `${[`Fit score: ${fit}/100`, keywords].filter(Boolean).join("\n")}\n\n${r.summary}`.trim(),
    list("Skills the job wants that you have", r.matchedSkills),
    list("Skills the job wants that your resume doesn't show", r.missingSkills),
    first.length
      ? `Do these first\n${first.map((a, i) => `${i + 1}. ${a.title}\n   ${a.detail}`).join("\n")}`
      : "",
    list("Before you send the cover letter", kit.letter?.notes ?? []),
    s ? list("Gaps to address", s.gaps.map((g) => `${g.gap} (${g.priority}): ${g.howToAddress}`)) : "",
    s ? list("Strengths to put forward", s.emphasize.map((e) => `${e.point} (${e.priority}): ${e.how}`)) : "",
    s
      ? list(
          "Bullets worth rewording",
          s.bullets.map((b) => `"${b.original}"\n  Try: "${b.rewrite}"\n  Why: ${b.why}`),
        )
      : "",
    list(
      "What was changed on your resume",
      r.changes.map((c) => `${c.change} ${c.reason}`),
    ),
    r.educationAdvice.recommendation
      ? `Education: ${r.educationAdvice.recommendation}. ${r.educationAdvice.placement}`.trim()
      : "",
    list("What couldn't be made", kit.problems),
    "Check every file before you send it. The resume only uses what you gave Rolevisor, but read it as the hiring manager would.",
  ];
  return `${sections.filter((x) => x.trim()).join("\n\n")}\n`;
}

/**
 * Runs `work` on each item, at most `limit` at a time, in order. Never throws: each item's own
 * work is expected to catch its errors. Stops starting new items once `stopped()` says so.
 */
export async function runPool<T>(
  items: T[],
  limit: number,
  work: (item: T, index: number) => Promise<void>,
  stopped: () => boolean = () => false,
): Promise<void> {
  let next = 0;
  const lane = async () => {
    while (next < items.length && !stopped()) {
      const index = next++;
      await work(items[index], index);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, lane));
}
