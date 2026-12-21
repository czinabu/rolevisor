import { findBoards } from "@/lib/findBoard";

// Finds a company's public job board from its name, for the Job search page's "add a company"
// box. Only the typed name comes here. Nothing is saved.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function GET(request: Request) {
  const name = (new URL(request.url).searchParams.get("name") ?? "").trim().slice(0, 80);
  if (name.length < 2) return Response.json({ error: "Type a company name." }, { status: 422 });
  try {
    const boards = await findBoards(name);
    return Response.json({ boards }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "Couldn't look that company up right now. Try again in a minute." }, { status: 500 });
  }
}
