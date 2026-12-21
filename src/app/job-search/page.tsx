"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { PageHeader } from "@/components/PageHeader";
import { Loading } from "@/components/Loading";
import { FreeBadge } from "@/components/FreeLabel";
import { BatchKitsPanel } from "@/components/BatchKitsPanel";
import { MAX_BATCH, companyOf } from "@/lib/batchKits";
import { rememberJobSource } from "@/lib/jobSource";
import { STATUSES, findLogged, useApplications, type Application } from "@/lib/applications";
import { useRequest } from "@/lib/useRequest";
import { useStoredState } from "@/lib/useStoredState";
import { EMPTY_HIDDEN, HIDDEN_JOBS_KEY, hiddenList, hideJob, unhideJob, type HiddenJobs } from "@/lib/hiddenJobs";
import { EMPTY_SEEN, SEEN_JOBS_KEY, recordSearch, type SeenJobs } from "@/lib/seenJobs";
import { ROLE_FINDER_TITLES_KEY, findCompanyBoards, searchJobs } from "@/lib/searchJobs";
import { scoreJobs, sortByFit } from "@/lib/rankJobs";
import {
  ATS_LABELS,
  FEEDS,
  STARTER_BOARDS,
  boardFromLink,
  boardKey,
  daysAgo,
  listingPostingText,
  splitTerms,
  type Board,
  type FeedId,
  type FoundBoard,
  type JobListing,
  type RemotePreference,
  type SearchResult,
} from "@/lib/jobSearch";

interface Form {
  titles: string;
  location: string;
  remote: RemotePreference;
  keywords: string;
  exclude: string;
  maxAgeDays: number;
  feeds: FeedId[];
  /** Leave out jobs already marked applied (or further along) in the application log. */
  hideApplied: boolean;
  /** Set once the titles have been filled in from Role finder or the target role. */
  seeded: boolean;
}

const EMPTY_FORM: Form = {
  titles: "",
  location: "",
  remote: "include",
  keywords: "",
  exclude: "",
  maxAgeDays: 30,
  feeds: ["remotive", "jobicy"],
  hideApplied: true,
  seeded: false,
};

const PAGE = 25;

function readJson<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function posted(iso: string): string {
  const d = daysAgo(iso);
  if (d === null) return "";
  if (d <= 0) return "Posted today";
  if (d === 1) return "Posted yesterday";
  if (d < 60) return `Posted ${d} days ago`;
  return `Posted ${Math.round(d / 30)} months ago`;
}

export default function JobSearchPage() {
  const router = useRouter();
  const [form, setForm, formLoaded] = useStoredState<Form>("job-helper:job-search", EMPTY_FORM);
  const [saved, setSaved, boardsLoaded] = useStoredState<{ boards: Board[] | null }>("job-helper:job-boards", { boards: null });
  const boards = saved.boards ?? STARTER_BOARDS;
  const [seenJobs, setSeenJobs, seenLoaded] = useStoredState<SeenJobs>(SEEN_JOBS_KEY, EMPTY_SEEN);
  const [newIds, setNewIds] = useState<Set<string>>(new Set());
  const [onlyNew, setOnlyNew] = useState(false);
  const [isFirst, setIsFirst] = useState(false);
  const seenRef = useRef(seenJobs);
  seenRef.current = seenJobs;
  const request = useRequest<SearchResult>();
  const { busy, error, data: result } = request;
  const [shown, setShown] = useState(PAGE);
  const [boardLink, setBoardLink] = useState("");
  const [boardError, setBoardError] = useState("");
  const [findingBoard, setFindingBoard] = useState(false);
  const [boardChoices, setBoardChoices] = useState<FoundBoard[]>([]);
  const [roleFinderTitles, setRoleFinderTitles] = useState<string[]>([]);
  const ran = useRef(false);
  // Jobs ticked for "Make kits". Kept across searches so picks from several searches add up.
  // Remembered in this browser so a refresh doesn't lose them.
  const [pickedStore, setPickedStore] = useStoredState<{ jobs: JobListing[] }>("job-helper:job-picked", { jobs: [] });
  const picked = pickedStore.jobs;
  const setPicked = (update: (all: JobListing[]) => JobListing[]) => setPickedStore({ jobs: update(picked) });
  const [hiddenStore, setHiddenStore] = useStoredState<HiddenJobs>(HIDDEN_JOBS_KEY, EMPTY_HIDDEN);
  const hiddenIds = hiddenStore.hidden;
  const hiddenJobs = hiddenList(hiddenStore);
  const [resume, setResume] = useState("");
  const [sortBy, setSortBy] = useState<"fit" | "newest">("fit");
  const [apps] = useApplications();

  const set = (patch: Partial<Form>) => setForm({ ...form, ...patch });

  function run(current: Form = form) {
    setShown(PAGE);
    return request.run(async () => {
      const found = await searchJobs({
        criteria: {
          titles: splitTerms(current.titles),
          location: current.location.trim(),
          remote: current.remote,
          keywords: splitTerms(current.keywords),
          exclude: splitTerms(current.exclude),
          maxAgeDays: current.maxAgeDays,
        },
        boards,
        feeds: current.feeds,
      });
      // Only a search that reached at least one source counts as a visit.
      if (found.sources.some((s) => s.ok)) {
        const update = recordSearch(seenRef.current, found.jobs.map((j) => j.id));
        seenRef.current = update.next;
        setSeenJobs(update.next);
        setNewIds(update.newIds);
        setIsFirst(update.first);
        if (update.newIds.size === 0) setOnlyNew(false);
      }
      return found;
    });
  }

  // On first open: fill the titles from Role finder (or the target role on Tailor), then search.
  useEffect(() => {
    if (!formLoaded || !boardsLoaded || !seenLoaded || ran.current) return;
    ran.current = true;
    const fromRoleFinder = readJson<{ titles?: string[] }>(ROLE_FINDER_TITLES_KEY)?.titles ?? [];
    setRoleFinderTitles(fromRoleFinder);
    setResume(readJson<{ resume?: string }>("job-helper:inputs")?.resume ?? "");
    let current = form;
    if (!form.seeded && !form.titles.trim()) {
      const target = readJson<{ background?: { targetRole?: string } }>("job-helper:inputs")?.background?.targetRole ?? "";
      const titles = fromRoleFinder.length ? fromRoleFinder.slice(0, 5).join(", ") : target.trim();
      current = { ...form, titles, seeded: true };
      setForm(current);
    }
    if (current.titles.trim()) void run(current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formLoaded, boardsLoaded, seenLoaded]);

  function addRoleFinderTitles() {
    const titles = splitTerms([form.titles, ...roleFinderTitles].join(","));
    set({ titles: titles.join(", ") });
  }

  function addFoundBoard(board: Board) {
    const { ats, slug, name } = board;
    if (boards.some((b) => boardKey(b) === boardKey(board))) {
      setBoardError(`${name} is already on the list.`);
      return;
    }
    setSaved({ boards: [...boards, { ats, slug, name }] });
    setBoardLink("");
    setBoardError("");
    setBoardChoices([]);
  }

  async function addBoard() {
    const typed = boardLink.trim();
    setBoardChoices([]);
    const board = boardFromLink(typed);
    if (board) return addFoundBoard(board);
    // Anything that looks like a link but isn't one of the supported boards.
    if (/[/:]|\.[a-z]{2,}$/i.test(typed)) {
      setBoardError(
        "That link isn't a job board Rolevisor can read. Try the company's name instead, or a link from Greenhouse, Lever, Ashby, Workday, SmartRecruiters, Recruitee, or Workable.",
      );
      return;
    }
    setFindingBoard(true);
    setBoardError("");
    try {
      const found = await findCompanyBoards(typed);
      if (!found.length) {
        setBoardError(
          `Couldn't find a public job board for "${typed}". If the company uses Workday or another system, paste a link to one of its job postings instead.`,
        );
      } else if (found.length === 1) {
        addFoundBoard(found[0]);
      } else {
        setBoardChoices(found);
      }
    } catch (e) {
      setBoardError(e instanceof Error ? e.message : "Couldn't look that company up right now.");
    } finally {
      setFindingBoard(false);
    }
  }

  function removeBoard(board: Board) {
    setSaved({ boards: boards.filter((b) => boardKey(b) !== boardKey(board)) });
  }

  function toggleFeed(feed: FeedId) {
    set({ feeds: form.feeds.includes(feed) ? form.feeds.filter((f) => f !== feed) : [...form.feeds, feed] });
  }

  function tailorFor(job: JobListing) {
    // Written straight to storage so the Tailor page finds it as soon as it opens.
    try {
      const inputs = readJson<Record<string, unknown>>("job-helper:inputs") ?? {};
      const jobPosting = listingPostingText(job);
      localStorage.setItem("job-helper:inputs", JSON.stringify({ ...inputs, jobPosting }));
      rememberJobSource({ link: job.url, company: companyOf(job), role: job.title, jobPosting });
      // Tailor starts the run itself when it has a model and a resume.
      sessionStorage.setItem("job-helper:auto-tailor", "1");
    } catch {
      request.fail("Couldn't hand the job to the Tailor page. Browser storage may be blocked.");
      return;
    }
    router.push("/tailor");
  }

  const isPicked = (job: JobListing) => picked.some((j) => j.id === job.id);

  function notInterested(job: JobListing) {
    setHiddenStore(hideJob(hiddenStore, job));
    // A hidden job can't stay picked for kits.
    setPicked((all) => all.filter((j) => j.id !== job.id));
  }

  function togglePick(job: JobListing) {
    setPicked((all) =>
      all.some((j) => j.id === job.id)
        ? all.filter((j) => j.id !== job.id)
        : all.length < MAX_BATCH
        ? [...all, job]
        : all,
    );
  }

  // Scored here in the browser against the saved resume; the resume is never sent to the server.
  const scored = useMemo(() => {
    if (!result || !resume.trim()) return null;
    const ranked = scoreJobs(result.jobs, resume);
    return sortBy === "fit" ? sortByFit(ranked) : ranked;
  }, [result, resume, sortBy]);
  const rows = scored ?? (result?.jobs ?? []).map((job) => ({ job, score: null as number | null, missing: [] as string[] }));

  const failed = result?.sources.filter((s) => !s.ok) ?? [];
  const allFailed = !!result && result.sources.length > 0 && failed.length === result.sources.length;
  // Each listing's entry in the application log, if it has one.
  const logged = useMemo(() => {
    const map = new Map<string, Application>();
    if (!result || !apps.length) return map;
    for (const job of result.jobs) {
      const app = findLogged(apps, { link: job.url, company: companyOf(job), role: job.title });
      if (app) map.set(job.id, app);
    }
    return map;
  }, [result, apps]);
  const applied = (job: JobListing) => {
    const app = logged.get(job.id);
    return !!app && app.status !== "ready";
  };
  const hiddenApplied = form.hideApplied ? rows.filter((r) => applied(r.job)).length : 0;
  const visible = rows.filter((r) => (!onlyNew || newIds.has(r.job.id)) && !(form.hideApplied && applied(r.job)));
  const shownRows = visible.filter((r) => !(r.job.id in hiddenIds));
  const hiddenInResults = visible.length - shownRows.length;
  const noSources = !boards.length && !form.feeds.length;

  return (
    <div className="space-y-8">
      <PageHeader title="Find open jobs">
        <p className="font-medium text-foreground">
          Searches live openings at the companies you pick and on remote job feeds, and shows the ones that fit.
        </p>
        <p>
          Rolevisor reads public job boards (Greenhouse, Lever, Ashby, Workday, SmartRecruiters, Recruitee, and Workable) and the Remotive and Jobicy feeds each time
          you open this page. You always apply yourself, on the company&apos;s own site. Only your search terms are sent,
          never your resume.
        </p>
        <p>
          <FreeBadge />
        </p>
      </PageHeader>

      <form
        className="card space-y-4 p-4 sm:p-5"
        onSubmit={(e) => {
          e.preventDefault();
          void run();
        }}
      >
        <label className="block space-y-1.5 text-sm">
          <span className="font-medium">Job titles</span>
          <input
            className="field"
            placeholder="e.g. Data analyst, Business analyst"
            value={form.titles}
            onChange={(e) => set({ titles: e.target.value })}
          />
          <span className="flex flex-wrap gap-x-3 text-xs text-muted">
            <span>Separate titles with commas. A job matches if its title has every word of one of them.</span>
            {roleFinderTitles.some((t) => !splitTerms(form.titles).some((f) => f.toLowerCase() === t.toLowerCase())) && (
              <button type="button" className="link" onClick={addRoleFinderTitles}>
                Add titles from Role finder
              </button>
            )}
          </span>
        </label>

        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block space-y-1.5 text-sm">
            <span className="font-medium">Location</span>
            <input
              className="field"
              placeholder="e.g. Chicago, IL (optional)"
              value={form.location}
              onChange={(e) => set({ location: e.target.value })}
            />
          </label>
          <label className="block space-y-1.5 text-sm">
            <span className="font-medium">Remote jobs</span>
            <select
              className="field"
              value={form.remote}
              onChange={(e) => set({ remote: e.target.value as RemotePreference })}
            >
              <option value="include">Include remote jobs</option>
              <option value="only">Remote jobs only</option>
              <option value="exclude">No remote jobs</option>
            </select>
          </label>
          <label className="block space-y-1.5 text-sm">
            <span className="font-medium">Must mention one of</span>
            <input
              className="field"
              placeholder="e.g. SQL, Tableau (optional)"
              value={form.keywords}
              onChange={(e) => set({ keywords: e.target.value })}
            />
          </label>
          <label className="block space-y-1.5 text-sm">
            <span className="font-medium">Hide titles or companies with</span>
            <input
              className="field"
              placeholder="e.g. Senior, Manager, Intern (optional)"
              value={form.exclude}
              onChange={(e) => set({ exclude: e.target.value })}
            />
          </label>
          <label className="block space-y-1.5 text-sm">
            <span className="font-medium">Posted within</span>
            <select
              className="field"
              value={form.maxAgeDays}
              onChange={(e) => set({ maxAgeDays: Number(e.target.value) })}
            >
              <option value={7}>The last week</option>
              <option value={14}>The last 2 weeks</option>
              <option value={30}>The last month</option>
              <option value={90}>The last 3 months</option>
              <option value={0}>Any time</option>
            </select>
          </label>
        </div>

        <details className="rounded-md border border-line p-3 text-sm">
          <summary className="cursor-pointer font-medium">
            Where to look ({boards.length} compan{boards.length === 1 ? "y" : "ies"}, {form.feeds.length} feed
            {form.feeds.length === 1 ? "" : "s"})
          </summary>
          <div className="mt-3 space-y-4">
            <fieldset className="space-y-2">
              <legend className="font-medium">Remote job feeds</legend>
              <div className="flex flex-wrap gap-4">
                {(Object.keys(FEEDS) as FeedId[]).map((f) => (
                  <label key={f} className="flex items-center gap-2">
                    <input type="checkbox" checked={form.feeds.includes(f)} onChange={() => toggleFeed(f)} />
                    {FEEDS[f].label}
                  </label>
                ))}
              </div>
            </fieldset>
            <div className="space-y-2">
              <p className="font-medium">Company job boards</p>
              <ul className="flex flex-wrap gap-2">
                {boards.map((b) => (
                  <li
                    key={boardKey(b)}
                    className="flex items-center gap-1 rounded-full border border-line py-0.5 pr-1 pl-3 text-xs"
                    title={`${ATS_LABELS[b.ats]}: ${b.slug}`}
                  >
                    {b.name}
                    <button
                      type="button"
                      className="rounded-full px-1.5 text-muted hover:bg-card hover:text-foreground"
                      aria-label={`Remove ${b.name}`}
                      onClick={() => removeBoard(b)}
                    >
                      ×
                    </button>
                  </li>
                ))}
              </ul>
              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  className="field flex-1"
                  placeholder="Add a company: type its name, or paste a link to its jobs"
                  value={boardLink}
                  onChange={(e) => {
                    setBoardLink(e.target.value);
                    setBoardError("");
                    setBoardChoices([]);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      if (!findingBoard) void addBoard();
                    }
                  }}
                />
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={!boardLink.trim() || findingBoard}
                  onClick={() => void addBoard()}
                >
                  {findingBoard ? "Looking..." : "Add"}
                </button>
              </div>
              {boardError && <p className="text-xs text-bad">{boardError}</p>}
              {boardChoices.length > 0 && (
                <div className="space-y-1 text-xs">
                  <p>Found more than one job board. Which one is it?</p>
                  <ul className="flex flex-wrap gap-2">
                    {boardChoices.map((b) => (
                      <li key={boardKey(b)}>
                        <button type="button" className="btn-secondary text-xs" onClick={() => addFoundBoard(b)}>
                          {b.name} on {ATS_LABELS[b.ats]} ({b.jobs} open job{b.jobs === 1 ? "" : "s"})
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <p className="text-xs text-muted">
                Type a company&apos;s name to find its job board on Greenhouse, Lever, Ashby, SmartRecruiters, Recruitee,
                or Workable. For Workday (common at large employers like banks, hospitals, and retailers), paste a link
                to one of the company&apos;s job postings.{" "}
                {saved.boards !== null && (
                  <button type="button" className="link" onClick={() => setSaved({ boards: null })}>
                    Reset to the starter list
                  </button>
                )}
              </p>
            </div>
          </div>
        </details>

        <div className="flex flex-wrap items-center gap-3">
          <button className="btn" type="submit" disabled={busy || noSources}>
            {busy ? "Searching..." : "Search jobs"}
          </button>
          {noSources && <span className="text-sm text-muted">Pick at least one company or feed to search.</span>}
        </div>
      </form>

      {picked.length > 0 && (
        <BatchKitsPanel
          picked={picked}
          onRemove={(job) => setPicked((all) => all.filter((j) => j.id !== job.id))}
          onClear={() => setPicked(() => [])}
        />
      )}

      {busy && <Loading message="Looking up open jobs..." hint="Checking each company's board. This takes a few seconds." />}

      {error && (
        <p role="alert" className="whitespace-pre-line rounded-lg border border-bad/40 bg-bad-soft p-3 text-sm text-bad">
          {error}
        </p>
      )}

      {formLoaded && !busy && !result && !error && !form.titles.trim() && (
        <p className="rounded-lg border bg-card p-3 text-sm">
          Add a job title or two above, or get suggestions from{" "}
          <Link href="/role-finder" className="link">
            Role finder
          </Link>{" "}
          first.
        </p>
      )}

      {result && !busy && (
        <section className="space-y-4" aria-live="polite">
          <div className="space-y-1">
            <h2 className="text-lg font-semibold tracking-tight">
              {allFailed
                ? "Couldn't reach any job sources"
                : result.matched === 0
                ? "No jobs match yet"
                : `${result.matched} job${result.matched === 1 ? "" : "s"} match`}
              {result.matched > result.jobs.length && (
                <span className="font-normal text-muted"> (showing the first {result.jobs.length})</span>
              )}
            </h2>
            <p className="text-xs text-muted">
              Searched {result.sources.length - failed.length} of {result.sources.length} sources
              {failed.length > 0 && "."}
            </p>
            {failed.length > 0 && (
              <details className="text-xs text-muted">
                <summary className="cursor-pointer">
                  {failed.length} couldn&apos;t be read
                </summary>
                <ul className="mt-1 list-disc pl-5">
                  {failed.map((s) => (
                    <li key={s.name}>
                      {s.name} {s.error}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>

          {allFailed && (
            <p className="text-sm text-muted">The job boards may be down or slow right now. Try again in a few minutes.</p>
          )}

          {result.matched === 0 && !allFailed && (
            <p className="text-sm text-muted">
              Try a shorter title (&ldquo;analyst&rdquo; instead of &ldquo;junior data analyst&rdquo;), include remote
              jobs, widen &ldquo;Posted within&rdquo;, or add companies you&apos;d like to work for.
            </p>
          )}

          {!allFailed && result.jobs.length > 0 && (
            <div className="flex flex-wrap items-center gap-3 rounded-lg border bg-card p-3 text-sm">
              {isFirst ? (
                <span>Rolevisor will point out new openings the next time you search.</span>
              ) : newIds.size > 0 ? (
                <>
                  <span>
                    <strong>{newIds.size}</strong> new since last time
                  </span>
                  <button type="button" className="link" onClick={() => setOnlyNew(!onlyNew)}>
                    {onlyNew ? "Show all matches" : "Show only new"}
                  </button>
                </>
              ) : (
                <span>Nothing new since last time.</span>
              )}
              <span className="text-xs text-muted">Your searches and seen jobs are remembered in this browser only.</span>
            </div>
          )}

          {logged.size > 0 && (
            <label className="flex w-fit items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={form.hideApplied}
                onChange={(e) => set({ hideApplied: e.target.checked })}
              />
              Hide jobs I&apos;ve already applied to
              {hiddenApplied > 0 && <span className="text-muted">({hiddenApplied} hidden)</span>}
            </label>
          )}

          {result.jobs.length > 0 && !scored && (
            <p className="rounded-lg border bg-card p-3 text-sm">
              Add your resume on the{" "}
              <Link href="/tailor" className="link">
                Tailor page
              </Link>{" "}
              and these jobs will be ranked by how well they fit it, best first.
            </p>
          )}
          {scored && result.jobs.length > 1 && (
            <label className="flex items-center gap-2 text-sm">
              <span className="font-medium">Sort by</span>
              <select className="field w-auto" value={sortBy} onChange={(e) => setSortBy(e.target.value as "fit" | "newest")}>
                <option value="fit">Best fit for my resume</option>
                <option value="newest">Newest first</option>
              </select>
            </label>
          )}

          {result.jobs.length > 0 && (
            <p className="text-sm text-muted">
              Tick up to {MAX_BATCH} jobs to make a tailored resume, cover letter, and advice for each in one go.
            </p>
          )}

          {hiddenJobs.length > 0 && (
            <details className="rounded-lg border bg-card p-3 text-sm">
              <summary className="cursor-pointer">
                {hiddenJobs.length} job{hiddenJobs.length === 1 ? "" : "s"} marked not interested
                {hiddenInResults > 0 && <span className="text-muted"> ({hiddenInResults} hidden from these results)</span>}
              </summary>
              <ul className="mt-2 space-y-1.5">
                {hiddenJobs.map((j) => (
                  <li key={j.id} className="flex items-center justify-between gap-3">
                    <span>
                      {j.title}
                      {j.company && <span className="text-muted"> · {j.company}</span>}
                    </span>
                    <button type="button" className="link shrink-0" onClick={() => setHiddenStore(unhideJob(hiddenStore, j.id))}>
                      Show again
                    </button>
                  </li>
                ))}
              </ul>
              <button type="button" className="link mt-2" onClick={() => setHiddenStore(EMPTY_HIDDEN)}>
                Show all again
              </button>
            </details>
          )}

          <ul className="space-y-3">
            {shownRows.slice(0, shown).map(({ job, score, missing }) => (
              <li key={job.id} className={`card space-y-2 p-4 ${isPicked(job) ? "border-accent" : ""}`}>
                <label className="flex w-fit items-center gap-2 text-xs">
                  <input
                    type="checkbox"
                    checked={isPicked(job)}
                    disabled={!isPicked(job) && picked.length >= MAX_BATCH}
                    onChange={() => togglePick(job)}
                  />
                  {isPicked(job)
                    ? "Picked for kits"
                    : picked.length >= MAX_BATCH
                    ? `${MAX_BATCH} jobs picked already`
                    : "Pick for kits"}
                </label>
                <div className="space-y-0.5">
                  <h3 className="font-semibold tracking-tight">
                    <a href={job.url} target="_blank" rel="noopener noreferrer" className="hover:underline">
                      {job.title}
                    </a>
                    {newIds.has(job.id) && (
                      <span className="ml-2 rounded-full bg-good-soft px-2 py-0.5 align-middle text-xs font-medium text-good">
                        New
                      </span>
                    )}
                    {logged.has(job.id) && (
                      <Link
                        href="/applications"
                        className="ml-2 rounded-full border border-line px-2 py-0.5 align-middle text-xs font-medium text-muted hover:text-foreground"
                        title="Open your application log"
                      >
                        In your log: {STATUSES[logged.get(job.id)!.status]}
                      </Link>
                    )}
                  </h3>
                  <p className="text-sm">
                    {job.company}
                    {job.location && <span className="text-muted"> · {job.location}</span>}
                  </p>
                  <p className="text-xs text-muted">
                    {[posted(job.postedAt), `via ${job.source}`].filter(Boolean).join(" · ")}
                  </p>
                </div>
                {score !== null && (
                  <p className="text-xs">
                    <span
                      className={`rounded-full px-2 py-0.5 font-medium ${
                        score >= 60 ? "bg-good-soft text-good" : "bg-card text-muted border border-line"
                      }`}
                    >
                      {score}% keyword match
                    </span>
                    {missing.length > 0 && <span className="text-muted"> · Missing: {missing.join(", ")}</span>}
                  </p>
                )}
                {job.matchedKeywords.length > 0 && (
                  <p className="flex flex-wrap gap-1.5 text-xs">
                    {job.matchedKeywords.map((k) => (
                      <span key={k} className="rounded-full bg-good-soft px-2 py-0.5 text-good">
                        {k}
                      </span>
                    ))}
                  </p>
                )}
                <div className="flex flex-wrap gap-2 pt-1">
                  <a href={job.url} target="_blank" rel="noopener noreferrer" className="btn-secondary">
                    View and apply
                  </a>
                  <button type="button" className="btn-secondary" onClick={() => tailorFor(job)}>
                    Tailor my resume for this
                  </button>
                  <button type="button" className="btn-secondary" onClick={() => notInterested(job)}>
                    Not interested
                  </button>
                </div>
              </li>
            ))}
          </ul>

          {picked.length > 0 && (
            <div className="sticky bottom-3 z-10 flex items-center justify-between gap-3 rounded-lg border border-accent bg-background/95 p-3 text-sm shadow-lg backdrop-blur">
              <span>
                {picked.length} of {MAX_BATCH} jobs picked
              </span>
              <a href="#batch-kits" className="btn">
                Make kits
              </a>
            </div>
          )}

          {shown < shownRows.length && (
            <button type="button" className="btn-secondary w-full" onClick={() => setShown(shown + PAGE)}>
              Show more ({shownRows.length - shown} left)
            </button>
          )}
        </section>
      )}
    </div>
  );
}
