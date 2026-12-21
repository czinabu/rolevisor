"use client";

import { useState } from "react";
import { download, followUpIcs, type Application } from "@/lib/applications";
import { followUpEmail, followUpMailto, googleCalendarUrl } from "@/lib/followUp";

/** Shown after "I applied": put the follow-up on a calendar, with the email already drafted. */
export function FollowUpPanel({ app, onClose }: { app: Application; onClose: () => void }) {
  const draft = followUpEmail(app);
  const [copied, setCopied] = useState(false);
  const google = googleCalendarUrl(app);

  async function copy() {
    try {
      await navigator.clipboard.writeText(`Subject: ${draft.subject}\n\n${draft.body}`);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <section className="card space-y-3 p-4 text-sm" aria-labelledby="followup-heading">
      <h2 id="followup-heading" className="font-medium">
        Add the follow-up to your calendar
      </h2>
      <p className="text-muted">
        {app.role || "This job"}
        {app.company && ` at ${app.company}`}: follow up on {app.followUp}. The reminder includes the email below, so
        it&apos;s ready when the day comes.
      </p>
      <div className="flex flex-wrap gap-2">
        {google && (
          <a className="btn" href={google} target="_blank" rel="noreferrer">
            Google Calendar
          </a>
        )}
        <button
          className="btn-secondary"
          onClick={() =>
            download(
              `follow-up-${(app.company || app.role || "job").toLowerCase().replace(/[^a-z0-9]+/g, "-")}.ics`,
              followUpIcs(app),
              "text/calendar",
            )
          }
        >
          Download .ics (Outlook, Apple)
        </button>
      </div>
      <div className="space-y-2 border-t border-line pt-3">
        <p className="font-medium">Drafted follow-up email</p>
        <p className="text-muted">Subject: {draft.subject}</p>
        <pre className="whitespace-pre-wrap rounded border border-line p-3 font-sans">{draft.body}</pre>
        <div className="flex flex-wrap gap-2">
          <a className="btn-secondary" href={followUpMailto(app)}>
            Open in email
          </a>
          <button className="btn-secondary" onClick={copy}>
            {copied ? "Copied" : "Copy email"}
          </button>
        </div>
      </div>
      <button className="link text-xs" onClick={onClose}>
        Done
      </button>
    </section>
  );
}
