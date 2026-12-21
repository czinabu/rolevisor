"use client";

import { useState } from "react";
import { markApplied, safeUrl, updateApplication, type Application } from "@/lib/applications";
import { buildKitFile, kitFileStems, type KitFileKind } from "@/lib/kitFiles";
import { useProfileLinks } from "@/lib/profileLinks";
import { useProjectLinks } from "@/lib/projectLinks";
import { saveBlob } from "@/lib/resumeDoc";

/**
 * Everything needed to send each waiting application, in one row: the resume and cover letter as
 * PDFs, the job's own page, and "I applied". Used on Today and at the top of Applications, so
 * nobody has to open an entry and dig for the files.
 */
export function ReadyToApplyList({
  apps,
  onApplied,
}: {
  apps: Application[];
  /** Called with the updated entry after "I applied", e.g. to offer the calendar reminder. */
  onApplied: (app: Application) => void;
}) {
  const [links] = useProfileLinks();
  const [projectLinks] = useProjectLinks();
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  async function save(app: Application, kind: KitFileKind) {
    const inputs = {
      resume: app.resume,
      letter: app.coverLetter,
      company: app.company,
      template: "classic" as const,
      links,
      projectLinks,
    };
    setBusy(`${app.id}:${kind}`);
    setError("");
    try {
      saveBlob(await buildKitFile(inputs, kind, "pdf"), `${kitFileStems(inputs)[kind]}.pdf`);
    } catch {
      setError("Couldn't build that file. Open the entry below for Word and other templates.");
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="space-y-2">
      <ol className="space-y-3">
        {apps.map((a, i) => (
          <li key={a.id} className="flex flex-col gap-2 border-t border-line pt-3 sm:flex-row sm:items-center sm:gap-3">
            <div className="min-w-0 flex-1">
              <span className="mr-2 text-muted tabular-nums">{i + 1}.</span>
              <span className="font-medium">{a.role || "Untitled role"}</span>
              {a.company && <span className="text-muted"> at {a.company}</span>}
            </div>
            <div className="flex flex-wrap gap-2">
              {a.resume.trim() && (
                <button className="btn-secondary" disabled={!!busy} onClick={() => void save(a, "resume")}>
                  {busy === `${a.id}:resume` ? "Building..." : "Resume"}
                </button>
              )}
              {a.coverLetter.trim() && (
                <button className="btn-secondary" disabled={!!busy} onClick={() => void save(a, "letter")}>
                  {busy === `${a.id}:letter` ? "Building..." : "Cover letter"}
                </button>
              )}
              {a.link && (
                <a className="btn-secondary" href={safeUrl(a.link)} target="_blank" rel="noreferrer">
                  Open the job
                </a>
              )}
              <button
                className="btn"
                onClick={() => {
                  const sent = markApplied(a);
                  try {
                    updateApplication(sent);
                    onApplied(sent);
                  } catch {
                    setError("Couldn't save that. Browser storage may be blocked.");
                  }
                }}
              >
                I applied
              </button>
            </div>
          </li>
        ))}
      </ol>
      {error && (
        <p role="alert" className="text-bad">
          {error}
        </p>
      )}
    </div>
  );
}

/** The steps above the list, said once. */
export const READY_STEPS =
  "For each job: download the resume and cover letter (PDF), open the job and apply on the company's site, then tap \u201cI applied\u201d. Rolevisor reminds you to follow up a week later.";
