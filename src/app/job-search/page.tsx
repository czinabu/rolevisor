"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { PageHeader } from "@/components/PageHeader";
import { Loading } from "@/components/Loading";
import { FreeBadge, KeyBadge } from "@/components/FreeLabel";
import { BatchKitsPanel } from "@/components/BatchKitsPanel";
import { MAX_BATCH, companyOf } from "@/lib/batchKits";
import { FROM_SEARCH_KEY, rememberJobSource } from "@/lib/jobSource";
import { STATUSES, findLogged, useApplications, type Application } from "@/lib/applications";
import { useRequest } from "@/lib/useRequest";
import { useSettings } from "@/lib/useSettings";
import { runTask } from "@/lib/ai";
import { needsModel } from "@/lib/providers";
import { cleanSimilarTitles, type SimilarTitlesResult } from "@/lib/similarTitles";
import { useStoredState } from "@/lib/useStoredState";
import { EMPTY_HIDDEN, HIDDEN_JOBS_KEY, hiddenList, hideJob, unhideJob, type HiddenJobs } from "@/lib/hiddenJobs";
import { EMPTY_SEEN, SEEN_JOBS_KEY, recordSearch, type SeenJobs } from "@/lib/seenJobs";
import { ROLE_FINDER_TITLES_KEY, checkBoards, findCompanyBoards, searchJobs } from "@/lib/searchJobs";
import { candidateBoards, keepChecked, mergeSuggested, type SuggestCompaniesResult } from "@/lib/suggestCompanies";
import { scoreJobs, sortByFit } from "@/lib/rankJobs";
import { EMPTY_FORM, JOB_BOARDS_KEY, JOB_SEARCH_KEY, type JobSearchForm } from "@/lib/jobSearchForm";
import { searchWebForJobs } from "@/lib/claude";
import { readJobLink } from "@/lib/readJobLink";
import { friendlyMessage } from "@/lib/errors";
import { WEB_SEARCH_COST, WEB_TITLES, formatCost, readWebJobs, splitWebJobs, webSearchCost } from "@/lib/webJobs";
import {
  ATS_LABELS,
  DESCRIPTION_CHARS,
  FEEDS,
  KEYED_FEEDS,
  MAX_BOARDS,
  MAX_RESULTS,
  STARTER_BOARDS,
  boardFromLink,
  boardKey,
  MAX_TERMS,
  daysAgo,
  filterJobs,
  isUndated,
  listingPostingText,
  splitTerms,
  type Board,
  type FeedId,
  type FoundBoard,
  type JobListing,
  type RemotePreference,
  type SearchResult,
} from "@/lib/jobSearch";

type Form = JobSearchForm;

/** What the last web search added, so the person can judge whether it was worth paying for. */
interface WebOutcome {
  /** Matching jobs that only web search turned up. */
  extra: number;
  /** Companies found on boards Rolevisor can read for free, not on the list yet. */
  companies: Board[];
  /** Dollars, or null when the model's price isn't known. */
  cost: number | null;
  searches: number;
  error?: string;
}


const PAGE = 25;

/**
 * Web search only gives a line about each posting. Reads the full posting (for free, through
 * Rolevisor's link reader) so ranking, tailoring, and kits work from the real text. A page that
 * can't be read keeps its one-line summary.
 */
async function withFullText(jobs: JobListing[]): Promise<JobListing[]> {
  const out = [...jobs];
  let next = 0;
  async function worker() {
    while (next < out.length) {
      const i = next++;
      try {
        const read = await readJobLink(out[i].url);
        const text = read.text.trim();
        if (text.length > out[i].description.length) {
          out[i] = {
            ...out[i],
            company: out[i].company || read.company,
            description: text.length > DESCRIPTION_CHARS ? `${text.slice(0, DESCRIPTION_CHARS).trimEnd()}…` : text,
          };
        }
      } catch {
        // Keep the summary.
      }
    }
  }
  await Promise.all(Array.from({ length: 6 }, worker));
  return out;
}

interface SavedBoards {
  /** The person's list, or null for the starter list. */
  boards: Board[] | null;
  /** Keys of the boards picked from the resume, so a new pick can replace them. */
  suggested?: string[];
  /** Why each picked company suits the person, by board key. */
  reasons?: Record<string, string>;
  /** Set once companies have been picked automatically, so it happens only on the first visit. */
  autoPicked?: boolean;
}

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

function payRange(min: number, max: number): string {
  const k = (n: number) => `$${Math.round(n / 1000)}k`;
  return min === max ? k(min) : `${k(min)}–${k(max)}`;
}

/** The feed's own site, so listings link back to where they came from (Himalayas and Remote OK ask for it). */
function feedSite(source: string): string | undefined {
  return [...Object.values(FEEDS), ...Object.values(KEYED_FEEDS)].find((f) => f.label === source)?.site;
}

export default function JobSearchPage() {
  const router = useRouter();
  const [form, setForm, formLoaded] = useStoredState<Form>(JOB_SEARCH_KEY, EMPTY_FORM);
  const [saved, setSaved, boardsLoaded] = useStoredState<SavedBoards>(JOB_BOARDS_KEY, { boards: null });
  const { settings, loaded: settingsLoaded } = useSettings();
  const noModel = settingsLoaded && needsModel(settings);
  const [picking, setPicking] = useState(false);
  const [pickNote, setPickNote] = useState<{ ok: boolean; text: string } | null>(null);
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
  // Today's "See new jobs" link opens this page with ?new=1 to show only the new ones.
  const wantNew = useRef(false);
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
  const readyCount = apps.filter((a) => a.status === "ready").length;
  // Web search is a Claude tool, so local models can't do it.
  const webReady = settings.provider === "claude" && !!settings.apiKey.trim();
  const webOn = !!form.webSearch && webReady;
  const [web, setWeb] = useState<WebOutcome | null>(null);
  // Jobs that came from web search, to label them in the list.
  const [webIds, setWebIds] = useState<Set<string>>(new Set());

  const canAsk = settingsLoaded && !needsModel(settings);
  const [extraTitles, setExtraTitles] = useState<string[]>([]);
  const [similarNote, setSimilarNote] = useState("");

  const set = (patch: Partial<Form>) => setForm({ ...form, ...patch });

  /** Web search only runs when the person presses Search, never on its own when the page opens. */
  function run(current: Form = form, list: Board[] = boards, useWeb = false) {
    setShown(PAGE);
    setWeb(null);
    setWebIds(new Set());
    return request.run(async () => {
      let titles = splitTerms(current.titles);
      let extra: string[] = [];
      setSimilarNote("");
      if (current.similar && canAsk && titles.length) {
        try {
          const answer = await runTask<SimilarTitlesResult>(settings, "similarTitles", { titles });
          extra = cleanSimilarTitles(answer, titles).slice(0, Math.max(0, MAX_TERMS - titles.length));
        } catch {
          setSimilarNote("Couldn't get similar titles from Claude, so this search used your titles and their common spellings.");
        }
      }
      setExtraTitles(extra);
      titles = [...titles, ...extra];
      const criteria = {
        titles,
        location: current.location.trim(),
        remote: current.remote,
        keywords: splitTerms(current.keywords),
        exclude: splitTerms(current.exclude),
        maxAgeDays: current.maxAgeDays,
        minSalary: current.minSalary ?? 0,
        requireSalary: current.requireSalary ?? false,
      };
      let outcome: WebOutcome | null = null;
      let webBoards: Board[] = [];
      let webOthers: JobListing[] = [];
      if (useWeb) {
        try {
          const answer = await searchWebForJobs(settings, criteria);
          const split = splitWebJobs(readWebJobs(answer.text, answer.resultUrls));
          const known = new Set(list.map(boardKey));
          webBoards = split.boards.filter((b) => !known.has(boardKey(b))).slice(0, Math.max(0, MAX_BOARDS - list.length));
          webOthers = split.others;
          outcome = { extra: 0, companies: [], cost: webSearchCost(answer.model, answer.usage), searches: answer.usage.searches };
        } catch (e) {
          // The free sources still run; the page says what went wrong with web search.
          outcome = { extra: 0, companies: [], cost: null, searches: 0, error: friendlyMessage(e) };
        }
      }
      // Boards found on the web are read like any other, which gives their full, current
      // postings and drops ones that have closed since the web saw them.
      const [fromFree, fullOthers] = await Promise.all([
        searchJobs({ criteria, boards: [...list, ...webBoards], feeds: current.feeds }),
        withFullText(webOthers),
      ]);
      webOthers = fullOthers;
      let found = fromFree;
      if (outcome && !outcome.error) {
        const webKeys = new Set(webBoards.map(boardKey));
        const boardOf = (j: JobListing) => j.id.split(":").slice(0, 2).join(":");
        const fromBoards = fromFree.jobs.filter((j) => webKeys.has(boardOf(j)));
        // Only companies with a matching opening are worth offering to save.
        const hiring = new Set(fromBoards.map(boardOf));
        const companies = webBoards.filter((b) => hiring.has(boardKey(b)));
        const all = filterJobs([...fromFree.jobs, ...webOthers], criteria);
        const freeIds = new Set(fromFree.jobs.map((j) => j.id));
        const fromOthers = all.filter((j) => !freeIds.has(j.id));
        const ids = new Set([...fromBoards, ...fromOthers].map((j) => j.id));
        outcome = { ...outcome, extra: ids.size, companies };
        setWebIds(ids);
        found = {
          ...fromFree,
          jobs: all.slice(0, MAX_RESULTS),
          matched: fromFree.matched - fromFree.jobs.length + all.length,
        };
      }
      setWeb(outcome);
      // Only a search that reached at least one source counts as a visit.
      if (found.sources.some((s) => s.ok)) {
        const update = recordSearch(seenRef.current, found.jobs.map((j) => j.id));
        seenRef.current = update.next;
        setSeenJobs(update.next);
        setNewIds(update.newIds);
        setIsFirst(update.first);
        if (update.newIds.size === 0) setOnlyNew(false);
        else if (wantNew.current) setOnlyNew(true);
        wantNew.current = false;
      }
      return found;
    });
  }

  /**
   * Asks the model for companies that suit the resume and location, keeps the ones whose boards
   * the server finds, and makes them the list. Returns the new list, or null when nothing changed.
   * The resume goes only to the person's own model; the server sees just the company names.
   */
  async function pickCompanies(current: Form, base: SavedBoards = saved): Promise<Board[] | null> {
    const inputs = readJson<{ resume?: string; background?: Record<string, unknown> }>("job-helper:inputs") ?? {};
    const location = current.location.trim() || readJson<{ value?: string }>("job-helper:location")?.value?.trim() || "";
    setPicking(true);
    setPickNote(null);
    try {
      const answer = await runTask<SuggestCompaniesResult>(settings, "suggestCompanies", {
        resume: inputs.resume ?? "",
        background: { targetRole: "", experience: "", skills: "", notes: "", education: [], ...inputs.background },
        titles: splitTerms(current.titles),
        location,
      });
      const { boards: candidates, reasons } = candidateBoards(answer);
      if (!candidates.length) throw new Error("none");
      const checked = await checkBoards(candidates);
      const kept = keepChecked(checked.boards, checked.statuses);
      if (!kept.length) {
        setPickNote({ ok: false, text: "None of the suggested companies' job boards could be found, so the list wasn't changed. Try again, or add companies by link." });
        setSaved({ ...base, autoPicked: true });
        return null;
      }
      const list = mergeSuggested(base.boards ?? STARTER_BOARDS, base.suggested ?? [], STARTER_BOARDS, kept);
      setSaved({ boards: list, suggested: kept.map(boardKey), reasons, autoPicked: true });
      setPickNote({
        ok: true,
        text: `Picked ${kept.length} compan${kept.length === 1 ? "y" : "ies"} for your background${location ? ` and ${location}` : ""}. See or change them under "Where to look."`,
      });
      return list;
    } catch (e) {
      setPickNote({
        ok: false,
        text: `Couldn't pick companies from your resume, so the list wasn't changed. ${e instanceof Error && e.message !== "none" ? e.message : "Try again in a minute."}`,
      });
      setSaved({ ...base, autoPicked: true });
      return null;
    } finally {
      setPicking(false);
    }
  }

  async function repick() {
    const list = await pickCompanies(form);
    if (list && form.titles.trim()) void run(form, list);
  }

  // On first open: fill the titles from Role finder (or the target role on Tailor), then search.
  useEffect(() => {
    if (!formLoaded || !boardsLoaded || !seenLoaded || !settingsLoaded || ran.current) return;
    ran.current = true;
    wantNew.current = new URLSearchParams(window.location.search).get("new") === "1";
    const fromRoleFinder = readJson<{ titles?: string[] }>(ROLE_FINDER_TITLES_KEY)?.titles ?? [];
    setRoleFinderTitles(fromRoleFinder);
    const savedResume = readJson<{ resume?: string }>("job-helper:inputs")?.resume ?? "";
    setResume(savedResume);
    let current = form;
    if (!form.seeded && !form.titles.trim()) {
      const target = readJson<{ background?: { targetRole?: string } }>("job-helper:inputs")?.background?.targetRole ?? "";
      const titles = fromRoleFinder.length ? fromRoleFinder.slice(0, 5).join(", ") : target.trim();
      current = { ...form, titles, seeded: true };
      setForm(current);
    }
    // The first time someone with a model and a resume opens the page, swap the starter list
    // for companies picked from their resume. Only once: after that the list is theirs to edit.
    if (saved.boards === null && !saved.autoPicked && savedResume.trim() && !needsModel(settings)) {
      void pickCompanies(current).then((list) => {
        if (current.titles.trim()) void run(current, list ?? boards);
      });
      return;
    }
    if (current.titles.trim()) void run(current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formLoaded, boardsLoaded, seenLoaded, settingsLoaded]);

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
    setSaved({ ...saved, boards: [...boards, { ats, slug, name }] });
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
    setSaved({ ...saved, boards: boards.filter((b) => boardKey(b) !== boardKey(board)) });
  }

  function saveWebCompanies(companies: Board[]) {
    const known = new Set(boards.map(boardKey));
    const add = companies.filter((b) => !known.has(boardKey(b)));
    setSaved({ boards: [...boards, ...add].slice(0, MAX_BOARDS) });
    if (web) setWeb({ ...web, companies: [] });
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
      // Lets Tailor offer a way back to these results for this job.
      sessionStorage.setItem(FROM_SEARCH_KEY, jobPosting);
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
          Rolevisor reads public job boards (Greenhouse, Lever, Ashby, Workday, SmartRecruiters, Recruitee, and Workable) and job feeds (Remotive, Jobicy, Arbeitnow, Himalayas, Remote OK, and The Muse) each time
          you open this page. You always apply yourself, on the company&apos;s own site. Only your search terms are sent,
          never your resume.
        </p>
        <p>
          <FreeBadge />
        </p>
      </PageHeader>

      <ol className="grid gap-2 text-sm sm:grid-cols-3" aria-label="How it works">
        {[
          "Search, then tick the jobs you like",
          "Make kits: a tailored resume and cover letter for each",
          "Apply from your Ready to apply list",
        ].map((step, i) => (
          <li key={step} className="flex items-baseline gap-2 rounded-lg border border-line px-3 py-2">
            <span className="font-semibold text-accent tabular-nums">{i + 1}</span>
            <span>{step}</span>
          </li>
        ))}
      </ol>

      {readyCount > 0 && (
        <div className="card flex flex-col gap-3 border-accent p-4 text-sm sm:flex-row sm:items-center">
          <span className="flex-1">
            {readyCount} job{readyCount === 1 ? " is" : "s are"} ready to apply, with the resume and cover letter made.
          </span>
          <Link href="/applications#ready" className="btn shrink-0 text-center">
            Start applying
          </Link>
        </div>
      )}

      <form
        className="card space-y-4 p-4 sm:p-5"
        onSubmit={(e) => {
          e.preventDefault();
          void run(form, boards, webOn);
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
            <span>Separate titles with commas. A job matches if its title has every word of one of them. Close spellings count too, like Sr for Senior or Developer for Engineer.</span>
            {roleFinderTitles.some((t) => !splitTerms(form.titles).some((f) => f.toLowerCase() === t.toLowerCase())) && (
              <button type="button" className="link" onClick={addRoleFinderTitles}>
                Add titles from Role finder
              </button>
            )}
            <Link href="/role-finder" className="link">
              Not sure what to search for? Get title ideas from your resume
            </Link>
          </span>
          {canAsk ? (
            <label className="flex items-center gap-2 text-xs">
              <input type="checkbox" checked={form.similar} onChange={(e) => set({ similar: e.target.checked })} />
              <span>Also try similar titles (Claude suggests them on your key, a small cost per search)</span>
            </label>
          ) : (
            <span className="block text-xs text-muted">
              Want similar titles tried too? <Link href="/settings" className="link">Add a Claude key</Link> to turn it on.
            </span>
          )}
          {extraTitles.length > 0 && (
            <span className="block text-xs text-muted">Also searched: {extraTitles.join(", ")}</span>
          )}
          {similarNote && <span className="block text-xs text-muted">{similarNote}</span>}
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
          <label className="block space-y-1.5 text-sm">
            <span className="font-medium">Minimum pay a year</span>
            <select
              className="field"
              value={form.minSalary ?? 0}
              onChange={(e) => set({ minSalary: Number(e.target.value) })}
            >
              <option value={0}>No minimum</option>
              {[40, 60, 80, 100, 120, 150, 200].map((k) => (
                <option key={k} value={k * 1000}>
                  ${k},000 or more
                </option>
              ))}
            </select>
            {(form.minSalary ?? 0) > 0 && (
              <label className="flex items-center gap-2 text-xs text-muted">
                <input
                  type="checkbox"
                  checked={form.requireSalary ?? false}
                  onChange={(e) => set({ requireSalary: e.target.checked })}
                />
                Hide jobs that don&apos;t list pay (most don&apos;t)
              </label>
            )}
          </label>
        </div>

        <details className="rounded-md border border-line p-3 text-sm">
          <summary className="cursor-pointer font-medium">
            Where to look ({boards.length} compan{boards.length === 1 ? "y" : "ies"}, {form.feeds.length} feed
            {form.feeds.length === 1 ? "" : "s"})
          </summary>
          <div className="mt-3 space-y-4">
            <fieldset className="space-y-2">
              <legend className="font-medium">Job feeds</legend>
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
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-medium">Company job boards</p>
                {noModel ? (
                  <KeyBadge />
                ) : (
                  <button type="button" className="btn-secondary" disabled={picking || !resume.trim()} onClick={() => void repick()}>
                    {picking ? "Picking companies..." : saved.suggested?.length ? "Pick again from my resume" : "Pick companies from my resume"}
                  </button>
                )}
              </div>
              {!noModel && !resume.trim() && (
                <p className="text-xs text-muted">
                  Add your resume on the{" "}
                  <Link href="/tailor" className="link">
                    Tailor page
                  </Link>{" "}
                  to have companies picked for your background.
                </p>
              )}
              {!saved.suggested?.length && saved.boards === null && (
                <p className="text-xs text-muted">
                  These are mostly tech companies to start with.
                  {noModel && " Add a Claude API key or a local model to get companies picked for your field and city instead."}
                </p>
              )}
              <ul className="flex flex-wrap gap-2">
                {boards.map((b) => (
                  <li
                    key={boardKey(b)}
                    className="flex items-center gap-1 rounded-full border border-line py-0.5 pr-1 pl-3 text-xs"
                    title={saved.reasons?.[boardKey(b)] ?? `${ATS_LABELS[b.ats]}: ${b.slug}`}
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
                  <button type="button" className="link" onClick={() => setSaved({ boards: null, autoPicked: true })}>
                    Reset to the starter list
                  </button>
                )}
              </p>
            </div>
          </div>
        </details>

        <div className="space-y-1 rounded-md border border-line p-3 text-sm">
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              className="mt-1"
              checked={webOn}
              disabled={!webReady}
              onChange={(e) => set({ webSearch: e.target.checked })}
            />
            <span>
              <span className="font-medium">Also search the whole web with Claude</span>
              <span className="block text-xs text-muted">
                Finds openings at companies that aren&apos;t on your list, on the sites they take applications on
                (Greenhouse, Lever, Ashby, Workday, iCIMS, SmartRecruiters, and more). Uses your Claude API key and costs{" "}
                {WEB_SEARCH_COST}, so it only runs when you press Search. Only your search terms are sent, never your
                resume.
                {splitTerms(form.titles).length > WEB_TITLES && ` It looks for your first ${WEB_TITLES} titles.`}
              </span>
              {settingsLoaded && !webReady && (
                <span className="block text-xs text-muted">
                  {settings.provider === "claude" ? "Add a Claude API key in " : "Local models can't search the web. Switch to Claude in "}
                  <Link href="/settings" className="link">
                    Settings
                  </Link>{" "}
                  to use this.
                </span>
              )}
            </span>
          </label>
        </div>

        {(picking || pickNote) && (
          <p className={`text-sm ${pickNote && !pickNote.ok ? "text-bad" : "text-muted"}`} role="status">
            {picking ? "Picking companies that fit your resume..." : pickNote?.text}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <button className="btn" type="submit" disabled={busy || picking || noSources}>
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

      {picking && !busy && <Loading message="Picking companies for you..." hint="Asking your model for employers that fit your resume, then checking their job boards." />}

      {busy && (
        <Loading
          message="Looking up open jobs..."
          hint={
            webOn
              ? "Searching the web with Claude, then checking each company's board. This takes up to a minute."
              : "Checking each company's board. This takes a few seconds."
          }
        />
      )}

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

          {web && (
            <div className="space-y-2 rounded-lg border bg-card p-3 text-sm">
              {web.error ? (
                <p>
                  <span className="font-medium">Web search didn&apos;t run:</span> {web.error} The results below are from
                  the free sources only.
                </p>
              ) : (
                <p>
                  <span className="font-medium">
                    {web.extra > 0
                      ? `Web search found ${web.extra} matching job${web.extra === 1 ? "" : "s"} the free sources didn't have`
                      : "Web search didn't find anything the free sources missed this time"}
                  </span>
                  {web.cost !== null
                    ? `, for about ${formatCost(web.cost)}`
                    : ` (${web.searches} search${web.searches === 1 ? "" : "es"})`}
                  .{web.extra === 0 && " You can leave it off for searches like this one."}
                </p>
              )}
              {web.companies.length > 0 && (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span>
                    {web.companies.length === 1
                      ? `${web.companies[0].name} can be checked for free from now on.`
                      : `${web.companies.length} of those companies (${web.companies
                          .slice(0, 4)
                          .map((b) => b.name)
                          .join(", ")}${web.companies.length > 4 ? ", ..." : ""}) can be checked for free from now on.`}
                  </span>
                  {boards.length < MAX_BOARDS ? (
                    <button type="button" className="link" onClick={() => saveWebCompanies(web.companies)}>
                      Add {web.companies.length === 1 ? "it" : "them"} to my list
                    </button>
                  ) : (
                    <span className="text-xs text-muted">Your list is full ({MAX_BOARDS}). Remove some to add these.</span>
                  )}
                </div>
              )}
            </div>
          )}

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
                    {webIds.has(job.id) && (
                      <span className="ml-2 rounded-full border border-line px-2 py-0.5 align-middle text-xs font-medium text-muted">
                        Found by web search
                      </span>
                    )}
                    {newIds.has(job.id) && (
                      <span className="ml-2 rounded-full bg-good-soft px-2 py-0.5 align-middle text-xs font-medium text-good">
                        New
                      </span>
                    )}
                    {logged.has(job.id) && (
                      <Link
                        href={logged.get(job.id)!.status === "ready" ? "/applications#ready" : `/applications#app-${logged.get(job.id)!.id}`}
                        className="ml-2 rounded-full border border-line px-2 py-0.5 align-middle text-xs font-medium text-muted hover:text-foreground"
                        title="Open it in Applications"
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
                    {[posted(job.postedAt)].filter(Boolean).join(" · ")}
                    {posted(job.postedAt) && " · "}
                    via{" "}
                    {feedSite(job.source) ? (
                      <a href={feedSite(job.source)} target="_blank" rel="noreferrer" className="underline">
                        {job.source}
                      </a>
                    ) : (
                      job.source
                    )}
                    {job.salaryMin !== undefined && job.salaryMax !== undefined && (
                      <span> · {payRange(job.salaryMin, job.salaryMax)}</span>
                    )}
                    {isUndated(job) && (
                      <span className="ml-2 rounded-full border border-line px-2 py-0.5" title="The posting doesn't say when it went up, so it may be old">
                        Date not listed
                      </span>
                    )}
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
