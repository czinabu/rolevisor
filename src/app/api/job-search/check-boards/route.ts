import { checkBoards } from "@/lib/fetchJobFeeds";
import { cleanBoards } from "@/lib/jobSearch";

// Checks that suggested company boards exist before Job search starts using them. Only the
// board names come here: never the resume, the API key, or anything else. Nothing is saved.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function POST(request: Request) {
  let body: Record<string, unknown> = {};
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    // Treated as an empty list below.
  }
  const boards = cleanBoards(body.boards);
  if (!boards.length) return Response.json({ error: "No company boards to check." }, { status: 422 });
  try {
    const statuses = await checkBoards(boards);
    return Response.json({ boards, statuses }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "Couldn't check those companies right now. Try again in a minute." }, { status: 500 });
  }
}
