"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { PageHeader } from "@/components/PageHeader";
import { FollowUpPanel } from "@/components/FollowUpPanel";
import {
  FOLLOW_UP_DAYS,
  addDays,
  ago,
  findLogged,
  isDue,
  markApplied,
  safeUrl,
  today,
  updateApplication,
  useApplications,
  type Application,
} from "@/lib/applications";
import { followUpMailto } from "@/lib/followUp";
import { companyOf } from "@/lib/batchKits";
import { EMPTY_HIDDEN, HIDDEN_JOBS_KEY, type HiddenJobs } from "@/lib/hiddenJobs";
import { EMPTY_SEEN, SEEN_JOBS_KEY, recordSearch, type SeenJobs } from "@/lib/seenJobs";
import { EMPTY_FORM, JOB_BOARDS_KEY, JOB_SEARCH_KEY, describeSearch, searchRequestFor, type JobSearchForm } from "@/lib/jobSearchForm";
import { searchJobs } from "@/lib/searchJobs";
import { scoreJobs, sortByFit, type RankedJob } from "@/lib/rankJobs";
import { needsModel } from "@/lib/providers";
import { useSettings } from "@/lib/useSettings";
import { useStoredState } from "@/lib/useStoredState";
import type { Board, JobListing } from "@/lib/jobSearch";

/** How many new jobs Today lists before pointing to Find jobs for the rest. */
const SHOWN_JOBS = 5;

type Matches =
  | { state: "idle" | "loading" }
  | { state: "error"; message: string }
  | { state: "done"; jobs: RankedJob[]; newCount: number; first: boolean };

function readJson<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function Section({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section className="card space-y-3 p-4 text-sm sm:p-5" aria-labelledby={id}>
      <h2 id={id} className="text-base font-semibold tracking-tight">
        {title}
      </h2>
      {children}
    </section>
  );
}

/** One line per item: what it is on the left, the buttons that finish it on the right. */
function Row({ children, actions, inline = false }: { children: React.ReactNode; actions: React.ReactNode; inline?: boolean }) {
  return (
    <li
      className={`flex gap-2 border-t border-line pt-3 sm:flex-row sm:items-center sm:gap-3 ${inline ? "flex-row items-center gap-3" : "flex-col"}`}
    >
      <div className="min-w-0 flex-1">{children}</div>
      <div className="flex shrink-0 flex-wrap gap-2">{actions}</div>
    </li>
  );
}

function what(a: Application) {
  return (
    <>
      <span className="font-medium">{a.role || "Untitled role"}</span>
      {a.company && <span className="text-muted"> at {a.company}</span>}
    </>
  );
}

/**
 * The page a returning visitor lands on: follow-ups that are due, jobs with a kit ready to send,
 * and new openings from their saved search. Each item has the one or two buttons that finish it,
 * so a busy person can clear the list in a few minutes and leave.
 */
export default function TodayPage() {
  const [apps, setApps, appsLoaded] = useApplications();
  const { settings, loaded: settingsLoaded } = useSettings();
  const [form, , formLoaded] = useStoredState<JobSearchForm>(JOB_SEARCH_KEY, EMPTY_FORM);
  const [hidden, , hiddenLoaded] = useStoredState<HiddenJobs>(HIDDEN_JOBS_KEY, EMPTY_HIDDEN);
  const [resume, setResume] = useState<string | null>(null);
  const [matches, setMatches] = useState<Matches>({ state: "idle" });
  const [searched, setSearched] = useState<JobSearchForm | null>(null);
  const [reminder, setReminder] = useState<Application | null>(null);
  const ran = useRef(false);

  const titles = form.titles.trim();
  const ready = formLoaded && hiddenLoaded && appsLoaded;

  useEffect(() => {
    setResume(readJson<{ resume?: string }>("job-helper:inputs")?.resume ?? "");
  }, []);

  // Runs the saved Find jobs search once, and counts it as a visit there too, so the same jobs
  // aren't flagged as new again later.
  useEffect(() => {
    if (!ready || ran.current) return;
    ran.current = true;
    // Job search fills its titles from Role finder or Tailor's target role on first open; do the same here.
    const target = readJson<{ background?: { targetRole?: string } }>("job-helper:inputs")?.background?.targetRole ?? "";
    const search: JobSearchForm = titles ? form : { ...form, titles: target.trim() };
    if (!search.titles.trim()) return;
    const boards = readJson<{ boards: Board[] | null }>(JOB_BOARDS_KEY)?.boards ?? null;
    const request = searchRequestFor(search, boards);
    if (!request.boards.length && !request.feeds.length) return;
    setSearched(search);
    setMatches({ state: "loading" });
    searchJobs(request)
      .then((found) => {
        let newIds = new Set<string>();
        let first = true;
        if (found.sources.some((s) => s.ok)) {
          const seen = readJson<SeenJobs>(SEEN_JOBS_KEY) ?? EMPTY_SEEN;
          const update = recordSearch({ ...EMPTY_SEEN, ...seen }, found.jobs.map((j) => j.id));
          try {
            localStorage.setItem(SEEN_JOBS_KEY, JSON.stringify(update.next));
          } catch {
            // Storage blocked: the jobs just show as new again next time.
          }
          newIds = update.newIds;
          first = update.first;
        }
        // Leave out jobs marked Not interested and ones already in the log.
        const logged = (job: JobListing) => !!findLogged(apps, { link: job.url, company: companyOf(job), role: job.title });
        const fresh = found.jobs.filter((j) => !(j.id in hidden.hidden) && !logged(j) && (first || newIds.has(j.id)));
        const resumeText = readJson<{ resume?: string }>("job-helper:inputs")?.resume ?? "";
        const ranked = resumeText.trim()
          ? sortByFit(scoreJobs(fresh, resumeText))
          : fresh.map((job) => ({ job, score: null, missing: [] }));
        setMatches({ state: "done", jobs: ranked, newCount: fresh.length, first });
      })
      .catch((e: unknown) =>
        setMatches({ state: "error", message: e instanceof Error ? e.message : "Couldn't look up jobs right now." }),
      );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  const due = useMemo(() => apps.filter((a) => isDue(a)), [apps]);
  const readyToApply = useMemo(() => apps.filter((a) => a.status === "ready"), [apps]);

  function save(app: Application) {
    setApps(apps.map((a) => (a.id === app.id ? app : a)));
  }

  const loaded = ready && settingsLoaded && resume !== null;
  const setup = [
    { done: !!resume?.trim(), label: "Add your resume", button: "Add resume", href: "/tailor", why: "so jobs are ranked by how well you fit" },
    { done: !!(titles || matches.state !== "idle"), label: "Pick the jobs you want", button: "Pick jobs", href: "/job-search", why: "so new openings show up here" },
  ];
  const setupLeft = setup.filter((s) => !s.done);
  const jobsDone = matches.state === "done" ? matches : null;
  const nothingToDo =
    loaded && !due.length && !readyToApply.length && (matches.state === "idle" || (jobsDone && jobsDone.newCount === 0));

  return (
    <div className="space-y-6">
      <PageHeader title="Today">
        <p>What needs you right now, with the button that finishes each one. Most days this takes a few minutes.</p>
      </PageHeader>

      {loaded && setupLeft.length > 0 && (
        <Section id="setup-heading" title={`Finish setting up (${setup.length - setupLeft.length} of ${setup.length} done)`}>
          <p className="text-muted">You only do this once. Everything stays in this browser.</p>
          <ul className="space-y-3">
            {setup.map((s) => (
              <Row
                key={s.href}
                inline
                actions={
                  s.done ? (
                    <span className="text-good">Done</span>
                  ) : (
                    <Link href={s.href} className="btn">
                      {s.button}
                    </Link>
                  )
                }
              >
                <span className={s.done ? "text-muted line-through" : "font-medium"}>{s.label}</span>
                {!s.done && <span className="text-muted">, {s.why}</span>}
              </Row>
            ))}
          </ul>
        </Section>
      )}

      {loaded && setupLeft.length === 0 && needsModel(settings) && (
        <p className="text-sm text-muted">
          Want a tailored resume and cover letter for each job?{" "}
          <Link href="/settings" className="link">
            Add a Claude API key or a free local model
          </Link>
          .
        </p>
      )}

      {due.length > 0 && (
        <Section id="due-heading" title={`Follow up (${due.length})`}>
          <p className="text-muted">No answer yet. A short, polite email asking about the timeline is enough, and it&apos;s already written.</p>
          <ul className="space-y-3">
            {due.map((a) => (
              <Row
                key={a.id}
                actions={
                  <>
                    <a className="btn" href={followUpMailto(a)}>
                      Write the email
                    </a>
                    <button
                      className="btn-secondary"
                      onClick={() =>
                        save({
                          ...a,
                          followUp: addDays(today(), FOLLOW_UP_DAYS),
                          notes: [a.notes.trim(), `Followed up ${today()}.`].filter(Boolean).join("\n"),
                        })
                      }
                    >
                      Done
                    </button>
                    <button className="btn-secondary" onClick={() => save({ ...a, followUp: addDays(today(), FOLLOW_UP_DAYS) })}>
                      Later
                    </button>
                  </>
                }
              >
                {what(a)}
                {a.dateApplied && <span className="text-muted">, applied {ago(a.dateApplied)}</span>}
              </Row>
            ))}
          </ul>
        </Section>
      )}

      {readyToApply.length > 0 && (
        <Section id="ready-heading" title={`Ready to apply (${readyToApply.length})`}>
          <p className="text-muted">
            Your tailored resume and cover letter are saved in{" "}
            <Link href="/applications" className="link">
              Applications
            </Link>
            . Open the job, apply on the company&apos;s site, then tap &ldquo;I applied&rdquo;.
          </p>
          <ul className="space-y-3">
            {readyToApply.map((a) => (
              <Row
                key={a.id}
                actions={
                  <>
                    {a.link && (
                      <a className="btn-secondary" href={safeUrl(a.link)} target="_blank" rel="noreferrer">
                        Open the job
                      </a>
                    )}
                    <button
                      className="btn"
                      onClick={() => {
                        const sent = markApplied(a);
                        updateApplication(sent);
                        setReminder(sent);
                      }}
                    >
                      I applied
                    </button>
                  </>
                }
              >
                {what(a)}
              </Row>
            ))}
          </ul>
        </Section>
      )}

      {reminder && <FollowUpPanel app={reminder} onClose={() => setReminder(null)} />}

      {matches.state !== "idle" && (
        <Section
          id="jobs-heading"
          title={
            jobsDone
              ? jobsDone.first
                ? `Jobs for you (${jobsDone.newCount})`
                : `New jobs since your last visit (${jobsDone.newCount})`
              : "New jobs for you"
          }
        >
          <p className="text-muted">
            {(searched && describeSearch(searched)) || "Your saved search"} ·{" "}
            <Link href="/job-search" className="link">
              Change search
            </Link>
          </p>
          {matches.state === "loading" && <p className="text-muted">Looking for new openings...</p>}
          {matches.state === "error" && <p className="text-bad">{matches.message}</p>}
          {jobsDone && jobsDone.newCount === 0 && <p>Nothing new since you last looked. Check back tomorrow.</p>}
          {jobsDone && jobsDone.newCount > 0 && (
            <>
              <ul className="space-y-3">
                {jobsDone.jobs.slice(0, SHOWN_JOBS).map(({ job, score }) => (
                  <Row
                    key={job.id}
                    inline
                    actions={
                      <a className="btn-secondary" href={safeUrl(job.url)} target="_blank" rel="noreferrer">
                        View
                      </a>
                    }
                  >
                    <span className="font-medium">{job.title}</span>
                    <span className="text-muted">
                      {" "}
                      at {job.company}
                      {job.location && ` · ${job.location}`}
                    </span>
                    {score !== null && <span className="ml-2 text-xs whitespace-nowrap text-muted">{score}% match</span>}
                  </Row>
                ))}
              </ul>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line pt-3">
                <Link href={jobsDone.first ? "/job-search" : "/job-search?new=1"} className="btn">
                  {jobsDone.newCount > SHOWN_JOBS ? `See all ${jobsDone.newCount}` : "Open in Find jobs"}
                </Link>
                <span className="text-muted">Tick the ones you like there to make a resume and cover letter for each in one go.</span>
              </div>
            </>
          )}
        </Section>
      )}

      {nothingToDo && setupLeft.length === 0 && (
        <p className="card p-5 text-sm">
          You&apos;re all caught up. Nothing to follow up on and no new jobs right now. Check back tomorrow.
        </p>
      )}
    </div>
  );
}
