"use client";

import type JSZip from "jszip";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { makeApplicationKit } from "@/lib/applicationKit";
import {
  CLAUDE_PARALLEL_JOBS,
  MAX_BATCH,
  adviceText,
  companyOf,
  groupByCompany,
  jobFolders,
  runPool,
  type BatchItem,
  type CompanyGroup,
} from "@/lib/batchKits";
import { kitStem, slug } from "@/lib/companyName";
import { friendlyMessage } from "@/lib/errors";
import { listingPostingText, type JobListing } from "@/lib/jobSearch";
import { addKitFiles } from "@/lib/kitFiles";
import { saveJob } from "@/lib/applications";
import { useProfileLinks } from "@/lib/profileLinks";
import { useProjectLinks } from "@/lib/projectLinks";
import { COST_ESTIMATE, PROVIDERS, needsModel } from "@/lib/providers";
import { TEMPLATES, saveBlob, type TemplateId } from "@/lib/resumeDoc";
import type { TailorRequest } from "@/lib/tailor";
import { useRequest } from "@/lib/useRequest";
import { useSettings } from "@/lib/useSettings";

type Profile = Pick<TailorRequest, "resume" | "background">;

const EMPTY_PROFILE: Profile = {
  resume: "",
  background: { targetRole: "", experience: "", skills: "", notes: "" },
};

/** The resume and background from the Tailor page, read fresh so edits made there count. */
function readProfile(): Profile {
  try {
    const saved = JSON.parse(localStorage.getItem("job-helper:inputs") ?? "{}") as Partial<Profile>;
    return {
      resume: typeof saved.resume === "string" ? saved.resume : "",
      background: { ...EMPTY_PROFILE.background, ...(saved.background ?? {}) },
    };
  } catch {
    return EMPTY_PROFILE;
  }
}

const STATUS_LABEL: Record<BatchItem["status"], string> = {
  waiting: "Waiting",
  working: "Working on it",
  done: "Ready",
  failed: "Didn't work",
};

const STATUS_STYLE: Record<BatchItem["status"], string> = {
  waiting: "text-muted",
  working: "text-accent",
  done: "text-good",
  failed: "text-bad",
};

/**
 * Makes the tailored resume, cover letter, and advice for each job picked on Job search, then
 * offers one zip per company. Runs in this browser with the visitor's own key, like Tailor.
 */
export function BatchKitsPanel({
  picked,
  onRemove,
  onClear,
}: {
  picked: JobListing[];
  onRemove: (job: JobListing) => void;
  onClear: () => void;
}) {
  const { settings, loaded } = useSettings();
  const [profile, setProfile] = useState<Profile>(EMPTY_PROFILE);
  const [items, setItems] = useState<BatchItem[]>([]);
  const [running, setRunning] = useState(false);
  // Jobs whose kit couldn't be written to the application log (storage blocked or full).
  const [unlogged, setUnlogged] = useState(0);
  const [template, setTemplate] = useState<TemplateId>("classic");
  const [links] = useProfileLinks();
  const [projectLinks] = useProjectLinks();
  const download = useRequest<void>();
  const stop = useRef(false);
  // The resume the finished kits were made from, for the advice file and file names.
  const madeFrom = useRef<Profile>(EMPTY_PROFILE);

  useEffect(() => setProfile(readProfile()), []);

  const noModel = loaded && needsModel(settings);
  const noResume = !profile.resume.trim();
  const local = PROVIDERS[settings.provider].isLocal;

  const update = (id: string, patch: Partial<BatchItem>) =>
    setItems((all) => all.map((i) => (i.job.id === id ? { ...i, ...patch } : i)));

  async function run(jobs: JobListing[], fresh: boolean) {
    const current = readProfile();
    setProfile(current);
    if (!current.resume.trim() || !jobs.length) return;
    madeFrom.current = current;
    stop.current = false;
    setRunning(true);
    setUnlogged(0);
    if (fresh) setItems(jobs.map((job) => ({ job, status: "waiting" })));
    else for (const job of jobs) update(job.id, { status: "waiting", error: undefined, kit: undefined });

    // A local model answers one request at a time, so one job at a time there.
    await runPool(
      jobs,
      local ? 1 : CLAUDE_PARALLEL_JOBS,
      async (job) => {
        update(job.id, { status: "working" });
        try {
          const kit = await makeApplicationKit(settings, { ...current, jobPosting: listingPostingText(job) });
          update(job.id, { status: "done", kit });
          try {
            saveJob({
              company: companyOf(job),
              role: job.title,
              link: job.url,
              resume: kit.result.tailoredResume,
              coverLetter: kit.letter?.letter ?? "",
              jobPosting: listingPostingText(job),
            });
          } catch {
            setUnlogged((n) => n + 1);
          }
        } catch (error) {
          update(job.id, { status: "failed", error: friendlyMessage(error) });
        }
      },
      () => stop.current,
    );
    // Jobs a stop left unstarted stay "waiting", so "Try again" picks them up.
    setRunning(false);
  }

  const groups = groupByCompany(items);
  const finished = items.filter((i) => i.status === "done").length;
  const redo = items.filter((i) => i.status === "failed" || (!running && i.status === "waiting"));
  const pickedIds = new Set(picked.map((j) => j.id));
  const batchIds = new Set(items.map((i) => i.job.id));
  const pickedChanged = picked.length !== items.length || picked.some((j) => !batchIds.has(j.id));

  async function fillCompany(zip: JSZip, group: CompanyGroup, root = "") {
    const { resume, background } = madeFrom.current;
    const folders = jobFolders(group.items.map((i) => i.job));
    for (const [n, item] of group.items.entries()) {
      const kit = item.kit!;
      const folder = [root, folders[n]].filter(Boolean).join("/");
      const prefix = folder ? `${folder}/` : "";
      await addKitFiles(
        zip,
        {
          resume: kit.result.tailoredResume,
          letter: kit.letter?.letter ?? "",
          company: group.company,
          template,
          links,
          projectLinks,
        },
        folder,
      );
      zip.file(`${prefix}advice-${slug(group.company) || "job"}.txt`, adviceText(item.job, kit, resume, background));
      zip.file(`${prefix}job-posting.txt`, `${listingPostingText(item.job)}\n`);
    }
  }

  const describe = () => "Couldn't build the zip. Try again, or use Tailor for that job.";
  const saveCompany = (group: CompanyGroup) =>
    download.run(
      async () => {
        const { default: JSZip } = await import("jszip");
        const zip = new JSZip();
        await fillCompany(zip, group);
        const tailored = group.items[0].kit!.result.tailoredResume;
        saveBlob(await zip.generateAsync({ type: "blob" }), `${kitStem(tailored, group.company)}.zip`);
      },
      { describe },
    );
  // Browsers ask before a page saves several files, so "all" is one zip with a folder per company.
  const saveAll = () =>
    download.run(
      async () => {
        const { default: JSZip } = await import("jszip");
        const zip = new JSZip();
        for (const group of groups) await fillCompany(zip, group, slug(group.company) || "other-jobs");
        saveBlob(await zip.generateAsync({ type: "blob" }), "rolevisor-application-kits.zip");
      },
      { describe },
    );

  return (
    <section id="batch-kits" className="card scroll-mt-20 space-y-4 p-4 sm:p-5" aria-labelledby="batch-heading">
      <div className="space-y-1">
        <h2 id="batch-heading" className="text-lg font-semibold tracking-tight">
          Make kits for {picked.length} picked job{picked.length === 1 ? "" : "s"}
        </h2>
        <p className="text-sm text-muted">
          For each job: a tailored resume, a cover letter, and advice, as PDF and Word. You get one zip per company.
          Pick up to {MAX_BATCH} jobs with the boxes on the results. Each one is checked against your resume from the{" "}
          <Link href="/tailor" className="link">
            Tailor page
          </Link>
          .
        </p>
      </div>

      {picked.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {picked.map((job) => (
            <li
              key={job.id}
              className="flex items-center gap-1 rounded-full border border-line py-0.5 pr-1 pl-3 text-xs"
            >
              {job.title} · {companyOf(job)}
              <button
                type="button"
                className="rounded-full px-1.5 text-muted hover:bg-card hover:text-foreground"
                aria-label={`Remove ${job.title} at ${companyOf(job)}`}
                onClick={() => onRemove(job)}
              >
                ×
              </button>
            </li>
          ))}
          <li>
            <button type="button" className="link text-xs" onClick={onClear}>
              Clear all
            </button>
          </li>
        </ul>
      )}

      {noResume && (
        <p className="rounded-lg border bg-card p-3 text-sm">
          Add your resume on the{" "}
          <Link href="/tailor" className="link">
            Tailor page
          </Link>{" "}
          first. Rolevisor uses the resume and background you saved there for every job.
        </p>
      )}
      {noModel && (
        <p className="rounded-lg border bg-card p-3 text-sm">
          Making kits needs an AI model.{" "}
          <Link href="/settings" className="link">
            Add your Claude API key or a local model in Settings
          </Link>
          .
        </p>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          className="btn"
          disabled={running || !picked.length || noResume || noModel || !loaded}
          onClick={() => void run(picked, true)}
        >
          {running
            ? `Making kits (${finished} of ${items.length} done)...`
            : items.length && !pickedChanged
            ? `Make ${picked.length} kit${picked.length === 1 ? "" : "s"} again`
            : `Make ${picked.length} kit${picked.length === 1 ? "" : "s"}`}
        </button>
        {running && (
          <button type="button" className="btn-secondary" onClick={() => (stop.current = true)}>
            Stop after the ones in progress
          </button>
        )}
        <label className="flex items-center gap-2 text-sm">
          <span>Template</span>
          <select className="field !w-auto" value={template} onChange={(e) => setTemplate(e.target.value as TemplateId)}>
            {Object.entries(TEMPLATES).map(([id, t]) => (
              <option key={id} value={id}>
                {t.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className="text-xs text-muted">
        {local
          ? "On a local model the jobs run one at a time, so this can take a while. "
          : `Each job is three requests on your own key, ${COST_ESTIMATE.fullApplication} on the default models. Two jobs run at a time. `}
        Keep this tab open until it finishes. Each finished kit goes to{" "}
        <Link href="/applications#ready" className="link">
          Applications
        </Link>{" "}
        as &ldquo;Ready to apply&rdquo;, with its resume, cover letter, and job link.
      </p>

      {items.length > 0 && (
        <ol className="divide-y divide-line rounded-lg border border-line text-sm">
          {items.map((item) => (
            <li key={item.job.id} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 p-3">
              <span className="min-w-0">
                <span className="font-medium">{item.job.title}</span>
                <span className="text-muted"> · {companyOf(item.job)}</span>
                {!pickedIds.has(item.job.id) && <span className="text-xs text-muted"> (unpicked)</span>}
                {item.error && <span className="block text-xs text-bad">{item.error}</span>}
                {item.kit && item.kit.problems.length > 0 && (
                  <span className="block text-xs text-muted">{item.kit.problems.join(" ")}</span>
                )}
              </span>
              <span className={`shrink-0 text-xs font-medium ${STATUS_STYLE[item.status]}`}>
                {STATUS_LABEL[item.status]}
                {item.status === "done" && item.kit && ` · fit ${Math.round(item.kit.result.matchScore)}/100`}
              </span>
            </li>
          ))}
        </ol>
      )}

      {finished > 0 && (
        <p className="text-sm">
          {unlogged > 0 ? (
            <span className="text-bad">
              {unlogged} kit{unlogged === 1 ? "" : "s"} couldn&apos;t be saved to the log. Browser storage may be full or
              blocked, so download {unlogged === 1 ? "it" : "them"} below.
            </span>
          ) : (
            <span className="flex flex-col gap-3 rounded-lg border border-accent bg-accent-soft p-3 sm:flex-row sm:items-center">
              <span className="flex-1">
                {running
                  ? `${finished} ready so far. They're waiting in Applications, with the resume and cover letter for each.`
                  : `All set: ${finished} job${finished === 1 ? " is" : "s are"} ready to apply, with the resume and cover letter for each.`}
              </span>
              <Link href="/applications#ready" className="btn shrink-0 text-center">
                Start applying
              </Link>
            </span>
          )}
        </p>
      )}

      {!running && redo.length > 0 && (
        <button type="button" className="btn-secondary" onClick={() => void run(redo.map((i) => i.job), false)}>
          Try the {redo.length} unfinished job{redo.length === 1 ? "" : "s"} again
        </button>
      )}

      {groups.length > 0 && (
        <div className="space-y-3 border-t border-line pt-4">
          <h3 className="text-sm font-medium">Download</h3>
          <div className="flex flex-wrap gap-2">
            {groups.length > 1 && (
              <button type="button" className="btn" disabled={download.busy} onClick={saveAll}>
                All {groups.length} companies (.zip)
              </button>
            )}
            {groups.map((g) => (
              <button
                key={g.company}
                type="button"
                className={groups.length > 1 ? "btn-secondary" : "btn"}
                disabled={download.busy}
                onClick={() => saveCompany(g)}
              >
                {g.company}
                {g.items.length > 1 ? ` (${g.items.length} jobs)` : ""} .zip
              </button>
            ))}
          </div>
          <p className="text-xs text-muted">
            Each company zip has the resume and cover letter as PDF and Word, an advice file with your fit score and
            what to fix first, and the job posting. Built on your device; nothing is uploaded. Read every file before
            you send it, or open the job on Tailor to edit it there.
          </p>
          {download.error && (
            <p role="alert" className="text-sm text-bad">
              {download.error}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
