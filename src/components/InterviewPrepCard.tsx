"use client";

import { useState } from "react";
import { Loading } from "@/components/Loading";
import { NoModel } from "@/components/FreeLabel";
import { runTask } from "@/lib/ai";
import type { Application } from "@/lib/applications";
import { prepToText, savePrep, type InterviewPrepResult } from "@/lib/interviewPrep";
import { needsModel, type ModelSettings } from "@/lib/providers";
import type { Background } from "@/lib/tailor";
import { useRequest } from "@/lib/useRequest";

/** Likely interview questions and draft screening answers for one logged job, made in this browser. */
export function InterviewPrepCard({
  app,
  resume,
  background,
  settings,
  initial,
}: {
  app: Application;
  /** The resume to draw answers from: the one saved with the job, or else the one on Tailor. */
  resume: string;
  background: Background;
  settings: ModelSettings;
  initial?: InterviewPrepResult;
}) {
  const request = useRequest<InterviewPrepResult>();
  const { busy, error } = request;
  const prep = request.data ?? initial ?? null;
  const [copied, setCopied] = useState(false);

  const missing = !app.jobPosting.trim()
    ? "Save the job posting with this application first (edit it on Tailor, then Save to log)."
    : !resume.trim()
      ? "Add your resume on the Tailor page first."
      : "";

  const run = () =>
    request.run(
      async () => {
        const result = await runTask<InterviewPrepResult>(settings, "interviewPrep", {
          resume,
          background,
          jobPosting: app.jobPosting,
          company: app.company,
          role: app.role,
        });
        savePrep(app.id, result);
        setCopied(false);
        return result;
      },
      { keep: true },
    );

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      request.fail("Couldn't copy. Select the text and copy it yourself.");
    }
  }

  return (
    <div className="space-y-3">
      <p className="text-muted">
        Likely questions with answers drawn from your resume and this posting, plus drafts for the screening
        questions most applications ask. Check every answer: it only knows what you&apos;ve told Rolevisor.
      </p>
      {needsModel(settings) ? (
        <NoModel feature="Interview prep" compact />
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <button className="btn" disabled={busy || !!missing} onClick={run}>
            {busy ? "Preparing..." : prep ? "Prepare again" : "Prepare me"}
          </button>
          {missing && <span className="text-xs text-muted">{missing}</span>}
        </div>
      )}
      {busy && <Loading message="Preparing your answers..." hint="This usually takes under a minute." />}
      {error && (
        <p role="alert" className="whitespace-pre-line text-bad">
          {error}
        </p>
      )}

      {prep && (
        <div className="space-y-4">
          <section className="space-y-2">
            <h3 className="font-medium">Screening questions</h3>
            <p className="text-xs text-muted">
              Answers marked &ldquo;Yours to fill in&rdquo; are about you, like pay and work authorization, so they
              are templates, not guesses.
            </p>
            <ul className="space-y-2">
              {prep.screening.map((s, i) => (
                <li key={i} className="rounded-md border border-line px-3 py-2">
                  <p className="font-medium">
                    {s.question}{" "}
                    {s.needsYou && (
                      <span className="ml-1 rounded-full bg-accent-soft px-2 py-0.5 text-xs font-medium text-accent">
                        Yours to fill in
                      </span>
                    )}
                  </p>
                  <p className="mt-1 whitespace-pre-wrap">{s.answer}</p>
                </li>
              ))}
            </ul>
          </section>

          <section className="space-y-2">
            <h3 className="font-medium">Likely interview questions</h3>
            <ul className="space-y-2">
              {prep.questions.map((q, i) => (
                <li key={i} className="rounded-md border border-line px-3 py-2">
                  <p className="font-medium">{q.question}</p>
                  <p className="mt-0.5 text-xs text-muted">{q.why}</p>
                  <p className="mt-1 whitespace-pre-wrap">{q.answer}</p>
                </li>
              ))}
            </ul>
          </section>

          {prep.askThem.length > 0 && (
            <section className="space-y-1">
              <h3 className="font-medium">Questions to ask them</h3>
              <ul className="list-disc space-y-1 pl-5">
                {prep.askThem.map((q, i) => (
                  <li key={i}>{q}</li>
                ))}
              </ul>
            </section>
          )}

          {prep.notes.length > 0 && (
            <ul className="list-disc space-y-1 pl-5 text-muted">
              {prep.notes.map((n, i) => (
                <li key={i}>{n}</li>
              ))}
            </ul>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <button className="btn-secondary" onClick={() => copy(prepToText(prep))}>
              {copied ? "Copied!" : "Copy all"}
            </button>
            <span className="text-xs text-muted">Saved in this browser only, and not part of the log backup.</span>
          </div>
        </div>
      )}
    </div>
  );
}
