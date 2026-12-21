"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { BulletCheckCard } from "@/components/BulletCheckCard";
import { CoverLetterCard } from "@/components/CoverLetterCard";
import { FormatCard } from "@/components/FormatCard";
import { OriginalDownloadCard } from "@/components/OriginalDownloadCard";
import { Loading } from "@/components/Loading";
import { KeywordMatchCard } from "@/components/KeywordMatchCard";
import { JobPostingInput } from "@/components/JobPostingInput";
import { PageHeader } from "@/components/PageHeader";
import { SuggestionsCard } from "@/components/SuggestionsCard";
import { Tabs } from "@/components/Tabs";
import { ResumeInput } from "@/components/ResumeInput";
import { TailorResults } from "@/components/TailorResults";
import type { ResumeLayout } from "@/lib/layout";
import { runTask } from "@/lib/ai";
import { FREE_FEATURES, needsModel, PROVIDERS } from "@/lib/providers";
import { NoModel } from "@/components/FreeLabel";
import { useRequest } from "@/lib/useRequest";
import {
  EDUCATION_STATUSES,
  EMPTY_EDUCATION,
  type Background,
  type Education,
  type EducationStatus,
  type TailorRequest,
  type TailorResult,
} from "@/lib/tailor";
import { useSettings } from "@/lib/useSettings";
import { useStoredState } from "@/lib/useStoredState";
import { SaveToLogCard } from "@/components/SaveToLogCard";
import { FROM_SEARCH_KEY, jobSourceFor, rememberJobSource, type JobSource } from "@/lib/jobSource";
import { parseSentJob } from "@/lib/sendJob";
import { SendJobSetup } from "@/components/SendJobSetup";
import { ApplicationKitCard } from "@/components/ApplicationKitCard";
import { KIT_STEPS, makeApplicationKit, type ApplicationKit, type KitStep } from "@/lib/applicationKit";

type Inputs = TailorRequest;

interface Tailored extends Partial<Omit<ApplicationKit, "result">> {
  result: TailorResult;
  /** The resume this result was made from, for the keyword check. */
  resume: string;
  /** Made with "Get everything": the cover letter and suggestions came too. */
  everything: boolean;
  /** Counts runs, so the cover letter and suggestions tabs load each new one. */
  run: number;
}

const EMPTY: Inputs = {
  resume: "",
  background: {
    targetRole: "",
    experience: "",
    skills: "",
    notes: "",
    education: [],
  },
  jobPosting: "",
};

const TABS = [
  { id: "tailor", label: "Tailored resume" },
  { id: "keywords", label: "Keyword match" },
  { id: "suggestions", label: "Suggestions" },
  { id: "format", label: "Formatting" },
  { id: "letter", label: "Cover letter" },
] as const;

type TabId = (typeof TABS)[number]["id"];

/** Tabs whose results come from plain code in the browser, with no model. */
const FREE_TABS: readonly TabId[] = ["format"];

function Empty({ children }: { children: React.ReactNode }) {
  return (
    <p className="rounded-xl border border-dashed border-line bg-card/50 p-8 text-center text-sm text-muted">
      {children}
    </p>
  );
}

const AUTO_RUN_KEY = "job-helper:auto-tailor";

export default function TailorPage() {
  const { settings, loaded } = useSettings();
  // Wait for the saved settings before deciding, so a saved key doesn't flash the no-key view.
  const noModel = loaded && needsModel(settings);
  const [inputs, setInputs, inputsLoaded] = useStoredState<Inputs>(
    "job-helper:inputs",
    EMPTY,
  );
  // A job sent by the "Send to Rolevisor" bookmarklet arrives in the address's #fragment.
  const [sentNote, setSentNote] = useState("");
  useEffect(() => {
    if (!inputsLoaded) return;
    const sent = parseSentJob(window.location.hash);
    if (!sent) return;
    history.replaceState(null, "", window.location.pathname);
    rememberJobSource({ link: sent.link, company: "", role: sent.title, jobPosting: sent.text });
    setInputs((current) => ({ ...current, jobPosting: sent.text }));
    setSentNote(`Job sent from ${sent.title || sent.link || "another page"}. Give it a quick look: menus or other text from the page can come along.`);
  }, [inputsLoaded, setInputs]);
  const [tab, setTab] = useState<TabId>("tailor");
  const request = useRequest<Tailored>();
  const { busy: tailoring, error: tailorError, data: tailored } = request;
  // The person's edits to the tailored resume, so the Keyword match tab scores what they'll send.
  const [edits, setEdits] = useState<{ source: TailorResult; text: string } | null>(null);
  const tailoredText = tailored
    ? edits?.source === tailored.result
      ? edits.text
      : tailored.result.tailoredResume
    : undefined;
  // Measured from the uploaded file. Kept in storage so it survives switching pages.
  const [stored, setStored] = useStoredState<{ layout: ResumeLayout | null }>("job-helper:layout", { layout: null });
  const layout = stored.layout;
  const setLayout = (layout: ResumeLayout | null) => setStored({ layout });
  // The cover letter as written or edited, so "Save to log" can keep it with the job.
  const [letter, setLetter] = useState("");
  // "Get everything": the cover letter and suggestions come with the tailored resume.
  const [kitPref, setKitPref] = useStoredState<{ everything: boolean }>("job-helper:everything", { everything: true });
  const everything = kitPref.everything;
  const [kitStep, setKitStep] = useState<{ step: KitStep; index: number } | null>(null);
  // The job's company, title, and link when it came from Job search or a read link.
  const [source, setSource] = useState<JobSource | null>(null);
  useEffect(() => setSource(jobSourceFor(inputs.jobPosting)), [inputs.jobPosting]);
  // Whether this job was sent here from Find jobs, to offer a way back to the results.
  const [fromSearch, setFromSearch] = useState(false);
  useEffect(() => {
    try {
      const sent = sessionStorage.getItem(FROM_SEARCH_KEY);
      setFromSearch(!!sent && sent === inputs.jobPosting);
    } catch {
      setFromSearch(false);
    }
  }, [inputs.jobPosting]);

  const setBackground = (patch: Partial<Background>) =>
    setInputs({ ...inputs, background: { ...inputs.background, ...patch } });

  // Always show at least one blank school so the fields are easy to find.
  const schools = inputs.background.education?.length
    ? inputs.background.education
    : [EMPTY_EDUCATION];
  const setSchool = (index: number, patch: Partial<Education>) =>
    setBackground({
      education: schools.map((s, i) => (i === index ? { ...s, ...patch } : s)),
    });

  function showResults(next: TabId) {
    setTab(next);
    setTimeout(() =>
      document
        .getElementById("results")
        ?.scrollIntoView({ behavior: "smooth" }),
    );
  }

  async function tailor() {
    // With no model, the button shows the free results instead of failing.
    if (noModel) {
      request.dismiss();
      showResults(inputs.jobPosting.trim() ? "keywords" : "format");
      return;
    }
    const run = (tailored?.run ?? 0) + 1;
    const done = await request.run(async () => {
      try {
        if (!everything) {
          return {
            result: await runTask<TailorResult>(settings, "tailor", inputs),
            resume: inputs.resume,
            everything: false,
            run,
          };
        }
        const kit = await makeApplicationKit(settings, inputs, (step, index) => setKitStep({ step, index }));
        return { ...kit, resume: inputs.resume, everything: true, run };
      } finally {
        setKitStep(null);
      }
    });
    if (done) showResults("tailor");
  }

  // "Tailor my resume for this" on Job search asks for an immediate run. Only with a model and a
  // resume does it start; otherwise the page opens as usual with the posting filled in.
  useEffect(() => {
    if (!loaded || !inputsLoaded) return;
    let wanted = false;
    try {
      wanted = sessionStorage.getItem(AUTO_RUN_KEY) !== null;
      if (wanted) sessionStorage.removeItem(AUTO_RUN_KEY);
    } catch {
      return;
    }
    if (wanted && !noModel && inputs.resume.trim() && inputs.jobPosting.trim()) void tailor();
    // Runs once when everything has loaded.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, inputsLoaded]);

  const hasEducation = schools.some((s) =>
    Object.values(s).some((v) => String(v).trim()),
  );
  const ready = inputs.resume.trim() && inputs.jobPosting.trim();
  // The free checks only need the resume.
  const canRun = noModel ? !!inputs.resume.trim() : !!ready;
  const tabs = TABS.map((t) => ({
    ...t,
    note: FREE_TABS.includes(t.id) ? "Free" : noModel ? "Needs a key" : undefined,
  }));

  return (
    <div className="space-y-10">
      <div className="space-y-4">
        {fromSearch && (
          <Link href="/job-search" className="link text-sm">
            &larr; Back to your job results
          </Link>
        )}
        <PageHeader title="Tailor your resume to a job">
          <p>
            Two steps: add your details, then see your results. Paste a job link and one click
            gets you the tailored resume, cover letter, keyword score, and advice. Everything stays
            in this browser until you ask for help.
          </p>
        </PageHeader>
        {!noModel && (
          <div className="card flex flex-col gap-3 bg-card p-4 text-sm sm:flex-row sm:items-center">
            <span className="flex-1">
              Not sure what you&apos;ll get? See full results for a sample resume first. No API key
              needed.
            </span>
            <Link href="/example" className="btn-secondary">
              See an example
            </Link>
          </div>
        )}
        {noModel ? (
          <div className="card space-y-3 bg-card p-4 text-sm">
            <p className="font-medium">No AI model set up yet. You can still use the free parts.</p>
            <ul className="list-disc space-y-0.5 pl-5 text-muted">
              {FREE_FEATURES.map((f) => (
                <li key={f}>{f}</li>
              ))}
            </ul>
            <p className="text-muted">
              For the tailored resume, suggestions, and cover letter,{" "}
              <Link href="/settings" className="link">
                add a Claude API key
              </Link>{" "}
              or connect LM Studio or Ollama in Settings.
            </p>
            <Link href="/example" className="btn-secondary">
              See full results for a sample resume
            </Link>
          </div>
        ) : (
          <p className="text-xs text-muted">
            Using: {PROVIDERS[settings.provider].label}
            {settings.model ? `, ${settings.model}` : ""} ·{" "}
            <Link href="/settings" className="link">
              change
            </Link>
          </p>
        )}
      </div>

      <div className="space-y-5">
        <h2 className="flex items-center gap-3 text-xl font-semibold tracking-tight">
          <span className="step-dot">
            1
          </span>
          Add your details
        </h2>

        <section className="card space-y-3 p-5">
          <h3 className="font-semibold">Your resume</h3>
          <ResumeInput
            text={inputs.resume}
            onChange={(resume) => setInputs({ ...inputs, resume })}
            onLayout={setLayout}
          />
        </section>

        <section className="card space-y-3 p-5">
          <h3 className="font-semibold">About you (optional)</h3>
          <p className="text-sm text-muted">
            Anything that isn&apos;t on your resume but helps explain your
            story.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <input
              className="field"
              placeholder="Kind of role you want, e.g. Data analyst"
              value={inputs.background.targetRole}
              onChange={(e) => setBackground({ targetRole: e.target.value })}
            />
            <input
              className="field"
              placeholder="Years of experience, e.g. 3"
              value={inputs.background.experience}
              onChange={(e) => setBackground({ experience: e.target.value })}
            />
          </div>
          <input
            className="field"
            placeholder="Skills you have that aren't on your resume"
            value={inputs.background.skills}
            onChange={(e) => setBackground({ skills: e.target.value })}
          />
          <textarea
            className="field h-24"
            placeholder="Anything else: career change, employment gap, side projects, what you're looking for..."
            value={inputs.background.notes}
            onChange={(e) => setBackground({ notes: e.target.value })}
          />

          <details
            className="space-y-3 rounded-lg border border-line bg-background/60 p-3"
            open={hasEducation}
          >
            <summary className="cursor-pointer text-sm font-medium">
              Education{hasEducation ? "" : " (optional)"}
            </summary>
            <p className="text-sm text-muted">
              Include school you didn&apos;t finish too. Rolevisor will suggest
              whether to list it, where it goes, and how to word it for each
              job.
            </p>
            {schools.map((school, i) => (
              <div
                key={i}
                className="space-y-3 rounded-lg border border-line bg-card p-3"
              >
                <div className="grid gap-3 sm:grid-cols-2">
                  <input
                    className="field"
                    placeholder="School, e.g. Ohio State University"
                    value={school.school}
                    onChange={(e) => setSchool(i, { school: e.target.value })}
                  />
                  <input
                    className="field"
                    placeholder="Degree or program, e.g. B.S. Computer Science"
                    value={school.program}
                    onChange={(e) => setSchool(i, { program: e.target.value })}
                  />
                  <select
                    className="field"
                    aria-label="Status"
                    value={school.status}
                    onChange={(e) =>
                      setSchool(i, {
                        status: e.target.value as EducationStatus | "",
                      })
                    }
                  >
                    <option value="">Status...</option>
                    {Object.entries(EDUCATION_STATUSES).map(
                      ([value, label]) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      ),
                    )}
                  </select>
                  <input
                    className="field"
                    placeholder="Dates, e.g. 2021–2023 or expected May 2027"
                    value={school.dates}
                    onChange={(e) => setSchool(i, { dates: e.target.value })}
                  />
                </div>
                <textarea
                  className="field h-20"
                  placeholder="Relevant coursework, credits earned, honors, or projects"
                  value={school.coursework}
                  onChange={(e) => setSchool(i, { coursework: e.target.value })}
                />
                {schools.length > 1 && (
                  <button
                    className="text-sm text-muted underline"
                    onClick={() =>
                      setBackground({
                        education: schools.filter((_, j) => j !== i),
                      })
                    }
                  >
                    Remove this school
                  </button>
                )}
              </div>
            ))}
            <button
              className="btn-secondary"
              onClick={() =>
                setBackground({ education: [...schools, EMPTY_EDUCATION] })
              }
            >
              Add another school
            </button>
          </details>
        </section>

        <section className="card space-y-3 p-5">
          <h3 className="font-semibold">The job posting</h3>
          <JobPostingInput
            text={inputs.jobPosting}
            onChange={(jobPosting) => setInputs({ ...inputs, jobPosting })}
          />
          {sentNote && <p className="text-xs text-muted">{sentNote}</p>}
          <SendJobSetup />
        </section>

        <div className="flex flex-wrap items-center gap-3 pt-2">
          <button
            className="btn px-5 py-2.5 text-base"
            disabled={!canRun || tailoring}
            onClick={tailor}
          >
            {tailoring
              ? everything ? "Working on it..." : "Tailoring..."
              : noModel
                ? "Check my resume for free"
                : everything
                  ? "Get everything"
                  : "Tailor my resume"}
          </button>
          {!noModel && (
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={everything}
                disabled={tailoring}
                onChange={(e) => setKitPref({ everything: e.target.checked })}
              />
              Also write the cover letter and advice
            </label>
          )}
          {!canRun && !tailoring && (
            <span className="text-sm text-muted">
              {noModel
                ? "Add your resume to run the free checks."
                : "Add your resume and a job posting to continue."}
            </span>
          )}
          <button
            className="ml-auto text-sm text-muted underline"
            onClick={() => {
              setInputs(EMPTY);
              request.reset();
            }}
          >
            Clear everything
          </button>
        </div>

        {tailoring && (
          <Loading
            message={
              !everything
                ? "Tailoring your resume..."
                : PROVIDERS[settings.provider].isLocal && kitStep
                  ? `${KIT_STEPS[kitStep.step]} (step ${kitStep.index + 1} of 3)...`
                  : "Tailoring your resume, writing your cover letter, and finding what to improve..."
            }
            hint={
              PROVIDERS[settings.provider].isLocal
                ? everything
                  ? "Your local model does one piece at a time, so this can take several minutes."
                  : "This can take a few minutes on a local model."
                : "This usually takes under a minute."
            }
          />
        )}

        {tailorError && (
          <p
            role="alert"
            className="whitespace-pre-line rounded-lg border border-bad/40 bg-bad-soft p-3 text-sm text-bad"
          >
            {tailorError}
          </p>
        )}
      </div>

      <div id="results" className="space-y-4 border-t border-line pt-8">
        <h2 className="flex items-center gap-3 text-xl font-semibold tracking-tight">
          <span className="step-dot">
            2
          </span>
          See your results
        </h2>
        {tailored?.everything && (
          <ApplicationKitCard
            kit={{ ...tailored, problems: tailored.problems ?? [] }}
            resume={tailoredText ?? tailored.result.tailoredResume}
            letter={letter}
            originalResume={tailored.resume}
            jobPosting={inputs.jobPosting}
            background={inputs.background}
            onOpen={setTab}
          />
        )}
        <Tabs tabs={tabs} value={tab} onChange={setTab} label="Results" />

        <div
          role="tabpanel"
          id="panel-tailor"
          aria-labelledby="tab-tailor"
          hidden={tab !== "tailor"}
        >
          {tailored ? (
            <>
              <TailorResults
                result={tailored.result}
                originalResume={tailored.resume}
                jobPosting={inputs.jobPosting}
                background={inputs.background}
                onEdit={(text) => setEdits({ source: tailored.result, text })}
              />
            </>
          ) : noModel ? (
            <NoModel feature="The tailored resume" />
          ) : (
            <Empty>
              {tailoring
                ? "Your tailored resume will appear here in a moment."
                : 'Add your resume and a job posting above, then press "Tailor my resume" to see it here.'}
            </Empty>
          )}
        </div>

        <div
          role="tabpanel"
          id="panel-keywords"
          aria-labelledby="tab-keywords"
          hidden={tab !== "keywords"}
        >
          {ready ? (
            <KeywordMatchCard
              resume={inputs.resume}
              jobPosting={inputs.jobPosting}
              background={inputs.background}
              // Before and after, as long as the resume is still the one that was tailored.
              tailoredResume={tailored?.resume === inputs.resume ? tailoredText : undefined}
            />
          ) : (
            <Empty>
              Add your resume and a job posting above to see which of the posting&apos;s keywords
              your resume has. No API key needed.
            </Empty>
          )}
        </div>

        <div
          role="tabpanel"
          id="panel-suggestions"
          aria-labelledby="tab-suggestions"
          hidden={tab !== "suggestions"}
        >
          {noModel ? (
            <NoModel feature="Written suggestions" />
          ) : ready ? (
            <SuggestionsCard
              key={tailored?.everything ? tailored.run : 0}
              initial={tailored?.suggestions}
              resume={inputs.resume}
              background={inputs.background}
              jobPosting={inputs.jobPosting}
              settings={settings}
            />
          ) : (
            <Empty>
              Add your resume and a job posting above to get suggestions for
              this job.
            </Empty>
          )}
        </div>

        <div
          role="tabpanel"
          id="panel-format"
          aria-labelledby="tab-format"
          hidden={tab !== "format"}
        >
          {inputs.resume.trim() ? (
            <div className="space-y-6">
              <FormatCard
                resume={inputs.resume}
                layout={layout}
                settings={settings}
                jobPosting={inputs.jobPosting}
                targetRole={inputs.background.targetRole}
              />
              <BulletCheckCard
                resume={inputs.resume}
                jobPosting={inputs.jobPosting}
                background={inputs.background}
              />
              <OriginalDownloadCard resume={inputs.resume} jobPosting={inputs.jobPosting} />
            </div>
          ) : (
            <Empty>
              Add your resume above to check its formatting and spacing, or
              to download it in a clean template.
            </Empty>
          )}
        </div>

        <div
          role="tabpanel"
          id="panel-letter"
          aria-labelledby="tab-letter"
          hidden={tab !== "letter"}
        >
          {noModel ? (
            <NoModel feature="Writing a cover letter" />
          ) : ready ? (
            <CoverLetterCard
              key={tailored?.everything ? tailored.run : 0}
              initial={tailored?.letter}
              resume={inputs.resume}
              background={inputs.background}
              jobPosting={inputs.jobPosting}
              settings={settings}
              onLetterChange={setLetter}
            />
          ) : (
            <Empty>
              Add your resume and a job posting above to write a cover letter.
            </Empty>
          )}
        </div>

        {(tailored || (ready && letter.trim())) && (
          // Remounts for a new posting, so a saved job never picks up another job's files.
          <SaveToLogCard
            key={inputs.jobPosting}
            resume={tailoredText ?? ""}
            coverLetter={ready ? letter : ""}
            jobPosting={inputs.jobPosting}
            targetRole={inputs.background.targetRole}
            source={source}
          />
        )}
      </div>
    </div>
  );
}
