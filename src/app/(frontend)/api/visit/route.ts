import { after, type NextRequest } from "next/server";
import { countVisit } from "@/lib/visit-store";
import { isBot, parseVisit, visitPage } from "@/lib/visits";

/** Adds one to today's total. Always answers 204, before the count is stored. */
export async function POST(request: NextRequest) {
  const done = new Response(null, { status: 204 });
  if (!visitPage(request.headers.get("origin") ?? "", "/sign-up") || isBot(request.headers.get("user-agent"))) return done;
  const visit = parseVisit(await request.text().catch(() => ""));
  if (visit) after(() => countVisit(visit).catch(() => {}));
  return done;
}
