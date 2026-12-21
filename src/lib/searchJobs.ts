"use client";

import { FriendlyError } from "./errors";
import type { Board, FoundBoard, SearchRequest, SearchResult, SourceStatus } from "./jobSearch";

/** Where Role finder leaves its suggested titles, so Job search can start from them. */
export const ROLE_FINDER_TITLES_KEY = "job-helper:role-finder-titles";

/**
 * Asks the Rolevisor server for live openings, since a browser can't read the job boards' APIs.
 * Only the criteria and the board list are sent. Works with or without a model.
 */
export async function searchJobs(request: SearchRequest): Promise<SearchResult> {
  let res: Response;
  try {
    res = await fetch("/api/job-search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(request),
    });
  } catch {
    throw new FriendlyError("Couldn't reach Rolevisor to look up jobs. Check your connection and try again.");
  }
  const data = (await res.json().catch(() => null)) as (SearchResult & { error?: string }) | null;
  if (!res.ok || !data || data.error || !Array.isArray(data.jobs)) {
    throw new FriendlyError(data?.error ?? "Couldn't look up jobs right now. Try again in a minute.");
  }
  return data;
}

/** Looks up a company's job boards by name, most likely first. Empty when none were found. */
export async function findCompanyBoards(name: string): Promise<FoundBoard[]> {
  let res: Response;
  try {
    res = await fetch(`/api/job-search/company?name=${encodeURIComponent(name)}`);
  } catch {
    throw new FriendlyError("Couldn't reach Rolevisor to look that company up. Check your connection and try again.");
  }
  const data = (await res.json().catch(() => null)) as { boards?: FoundBoard[]; error?: string } | null;
  if (!res.ok || !data || data.error || !Array.isArray(data.boards)) {
    throw new FriendlyError(data?.error ?? "Couldn't look that company up right now. Try again in a minute.");
  }
  return data.boards;
}

/**
 * Asks the Rolevisor server which of these boards exist, and how many openings each has.
 * Returns the boards as the server cleaned them, with a status for each in the same order.
 */
export async function checkBoards(boards: Board[]): Promise<{ boards: Board[]; statuses: SourceStatus[] }> {
  let res: Response;
  try {
    res = await fetch("/api/job-search/check-boards", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ boards }),
    });
  } catch {
    throw new FriendlyError("Couldn't reach Rolevisor to check the suggested companies. Check your connection and try again.");
  }
  const data = (await res.json().catch(() => null)) as { boards?: Board[]; statuses?: SourceStatus[]; error?: string } | null;
  if (!res.ok || !data || data.error || !Array.isArray(data.boards) || !Array.isArray(data.statuses)) {
    throw new FriendlyError(data?.error ?? "Couldn't check the suggested companies right now. Try again in a minute.");
  }
  return { boards: data.boards, statuses: data.statuses };
}
