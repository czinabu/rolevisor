import { searchJobs } from "@/lib/fetchJobFeeds";
import { FEEDS, cleanBoards, cleanCriteria, type FeedId } from "@/lib/jobSearch";

// Looks up live openings for the Job search page. Only the search criteria and the list of
// company boards come here: never the resume, the API key, or anything else. Nothing is saved.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function POST(request: Request) {
  let body: Record<string, unknown> = {};
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    // An empty search: no titles, starter feeds only.
  }
  const feeds = (Array.isArray(body.feeds) ? body.feeds : []).filter((f): f is FeedId => typeof f === "string" && f in FEEDS);
  const req = { criteria: cleanCriteria(body.criteria), boards: cleanBoards(body.boards), feeds: [...new Set(feeds)] };
  if (!req.boards.length && !req.feeds.length) {
    return Response.json({ error: "Pick at least one company board or job feed to search." }, { status: 422 });
  }
  try {
    const result = await searchJobs(req);
    return Response.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "Something went wrong looking up jobs. Try again in a minute." }, { status: 500 });
  }
}
