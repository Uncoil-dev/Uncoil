import { after, type NextRequest } from "next/server";
import { countVisit } from "@/lib/visit-store";
import { isBot, MAX_VISIT_LENGTH, parseVisit, visitPage } from "@/lib/visits";

/** For everyone together, so no address is needed. Kept in memory: a flood must not reach Redis, which also holds the plan limits. */
const MAX_PER_MINUTE = 1_200;
let minute = 0;
let counted = 0;

function hasRoom() {
  const now = Math.floor(Date.now() / 60_000);
  if (now !== minute) { minute = now; counted = 0; }
  return ++counted <= MAX_PER_MINUTE;
}

/** Adds one to today's total. Always answers 204, before the count is stored. */
export async function POST(request: NextRequest) {
  const done = new Response(null, { status: 204 });
  if (!visitPage(request.headers.get("origin") ?? "", "/sign-up") || isBot(request.headers.get("user-agent"))) return done;
  // Browsers always send the length of a text body. Without this check a huge body would be read first.
  const length = Number(request.headers.get("content-length"));
  if (!length || length > MAX_VISIT_LENGTH || !hasRoom()) return done;
  const visit = parseVisit(await request.text().catch(() => ""));
  if (visit) after(() => countVisit(visit).catch(() => {}));
  return done;
}
