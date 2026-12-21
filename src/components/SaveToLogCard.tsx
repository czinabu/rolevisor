"use client";

import Link from "next/link";
import { useState } from "react";
import {
  FOLLOW_UP_DAYS,
  addDays,
  logApplied,
  saveJob,
  today,
  updateApplication,
  type Application,
} from "@/lib/applications";
import { guessCompany } from "@/lib/companyName";
import type { JobSource } from "@/lib/jobSource";

type Step =
  | { step: "offer" }
  | { step: "form"; company: string; role: string; link: string; remind: boolean; later: boolean }
  | { step: "saved"; app: Application };

/**
 * The step after tailoring: log the job as applied (with a follow-up a week out), or put it on the
 * Ready to apply list for later. Saves the job to the application log with the tailored resume, the
 * cover letter and the posting, and a follow-up reminder a week out.
 */
export function SaveToLogCard({
  resume,
  coverLetter,
  jobPosting,
  targetRole,
  source,
}: {
  resume: string;
  coverLetter: string;
  jobPosting: string;
  targetRole: string;
  /** Where this job came from (Job search or a read link), to fill in the form. */
  source?: JobSource | null;
}) {
  const [state, setState] = useState<Step>({ step: "offer" });
  const [error, setError] = useState("");

  const write = (save: () => void) => {
    try {
      save();
      setError("");
      return true;
    } catch {
      setError("Couldn't save to the log. Browser storage may be blocked.");
      return false;
    }
  };

  const what = [resume.trim() && "tailored resume", coverLetter.trim() && "cover letter"].filter(Boolean);

  if (state.step === "saved") {
    const { app } = state;
    const stale = app.resume !== resume || app.coverLetter !== coverLetter;
    return (
      <div className="card space-y-2 p-4 text-sm">
        <p>
          {app.status === "ready" ? (
            <>Saved to your Ready to apply list, with this resume{coverLetter.trim() ? " and cover letter" : ""}.</>
          ) : (
            <>
              Logged as applied
              {app.followUp ? <>. Rolevisor will remind you to follow up on {app.followUp}</> : ""}.
            </>
          )}
        </p>
        <div className="flex flex-wrap gap-2">
          <Link href={app.status === "ready" ? "/applications#ready" : `/applications#app-${app.id}`} className="btn">
            {app.status === "ready" ? "Go to Ready to apply" : "See it in Applications"}
          </Link>
          <Link href="/job-search" className="btn-secondary">
            Find more jobs
          </Link>
        </div>
        {stale && (
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-muted">
              Your {what.length ? what.join(" or ") : "files"} changed since you saved.
            </span>
            <button
              className="btn-secondary"
              onClick={() => {
                const next = { ...app, resume, coverLetter };
                if (write(() => updateApplication(next))) setState({ step: "saved", app: next });
              }}
            >
              Update the saved copy
            </button>
          </div>
        )}
        {error && <p role="alert" className="text-bad">{error}</p>}
      </div>
    );
  }

  if (state.step === "form") {
    return (
      <form
        className="card space-y-3 p-4 text-sm"
        onSubmit={(e) => {
          e.preventDefault();
          let app: Application | null = null;
          const ok = write(() => {
            const job = { company: state.company.trim(), role: state.role.trim(), link: state.link.trim(), resume, coverLetter, jobPosting };
            app = state.later ? saveJob(job).app : logApplied(job, state.remind ? addDays(today(), FOLLOW_UP_DAYS) : "");
          });
          if (ok && app) setState({ step: "saved", app });
        }}
      >
        <div className="flex flex-wrap gap-3">
          <input
            className="field w-auto flex-1"
            placeholder="Company"
            aria-label="Company"
            value={state.company}
            onChange={(e) => setState({ ...state, company: e.target.value })}
          />
          <input
            className="field w-auto flex-1"
            placeholder="Job title"
            aria-label="Job title"
            value={state.role}
            onChange={(e) => setState({ ...state, role: e.target.value })}
          />
          <button className="btn" disabled={!state.company.trim() && !state.role.trim()}>
            {state.later ? "Save for later" : "Log it"}
          </button>
        </div>
        <input
          className="field"
          placeholder="Link to the job posting (optional)"
          aria-label="Link to the job posting"
          value={state.link}
          onChange={(e) => setState({ ...state, link: e.target.value })}
        />
        {!state.later && (
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={state.remind}
              onChange={(e) => setState({ ...state, remind: e.target.checked })}
            />
            Remind me to follow up in a week if I haven&apos;t heard back
          </label>
        )}
        <p className="text-xs text-muted">
          {what.length
            ? `Saves the ${what.join(" and ")} you see here and the job posting, so you can download them again later.`
            : "Saves the job posting with it."}{" "}
          Kept in this browser only.
        </p>
        {error && <p role="alert" className="text-bad">{error}</p>}
      </form>
    );
  }

  return (
    <div className="card flex flex-wrap items-center gap-3 p-4 text-sm">
      <span className="font-medium">Next:</span>
      {[
        { later: false, label: "I'm applying now" },
        { later: true, label: "Save to apply later" },
      ].map(({ later, label }) => (
        <button
          key={label}
          className={later ? "btn-secondary" : "btn"}
          onClick={() =>
            setState({
              step: "form",
              company: source?.company || guessCompany(jobPosting),
              role: source?.role || targetRole,
              link: source?.link ?? "",
              remind: true,
              later,
            })
          }
        >
          {label}
        </button>
      ))}
      <span className="w-full text-xs text-muted">
        Either way, this resume{coverLetter.trim() ? " and cover letter stay" : " stays"} with the job in Applications.
        &ldquo;Later&rdquo; puts it on your Ready to apply list.
      </span>
    </div>
  );
}
