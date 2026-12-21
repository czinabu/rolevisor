import { STARTER_BOARDS, splitTerms, type Board, type FeedId, type RemotePreference, type SearchRequest } from "./jobSearch";

/** Where the Job search page keeps its filters, so Today can run the same search. */
export const JOB_SEARCH_KEY = "job-helper:job-search";
/** The company boards the person searches; null means the starter list. */
export const JOB_BOARDS_KEY = "job-helper:job-boards";

export interface JobSearchForm {
  titles: string;
  location: string;
  remote: RemotePreference;
  keywords: string;
  exclude: string;
  maxAgeDays: number;
  /** Also search for titles Claude says mean the same thing. */
  similar: boolean;
  /** Minimum yearly pay in US dollars; 0 means no minimum. */
  minSalary: number;
  requireSalary: boolean;
  feeds: FeedId[];
  /** Leave out jobs already marked applied (or further along) in the application log. */
  hideApplied: boolean;
  /** Set once the titles have been filled in from Role finder or the target role. */
  seeded: boolean;
  /** Also search the whole web with Claude. Costs the person a few cents, so it's off until they pick it. */
  webSearch?: boolean;
}

export const EMPTY_FORM: JobSearchForm = {
  titles: "",
  location: "",
  remote: "include",
  keywords: "",
  exclude: "",
  maxAgeDays: 30,
  similar: false,
  minSalary: 0,
  requireSalary: false,
  feeds: ["remotive", "jobicy", "himalayas", "remoteok", "themuse"],
  hideApplied: true,
  seeded: false,
};

/** The request the server needs for this form. */
export function searchRequestFor(form: JobSearchForm, boards: Board[] | null): SearchRequest {
  return {
    criteria: {
      titles: splitTerms(form.titles),
      location: form.location.trim(),
      remote: form.remote,
      keywords: splitTerms(form.keywords),
      exclude: splitTerms(form.exclude),
      maxAgeDays: form.maxAgeDays,
      minSalary: form.minSalary ?? 0,
      requireSalary: form.requireSalary ?? false,
    },
    boards: boards ?? STARTER_BOARDS,
    feeds: form.feeds,
  };
}

/** "Data analyst, Business analyst · Chicago, IL or remote · last month", for a one-line summary. */
export function describeSearch(form: JobSearchForm): string {
  const titles = splitTerms(form.titles);
  const where =
    form.remote === "only"
      ? "Remote only"
      : form.location.trim()
      ? `${form.location.trim()}${form.remote === "include" ? " or remote" : ""}`
      : form.remote === "exclude"
      ? "Anywhere, not remote"
      : "Anywhere";
  return [titles.join(", "), where].filter(Boolean).join(" · ");
}
