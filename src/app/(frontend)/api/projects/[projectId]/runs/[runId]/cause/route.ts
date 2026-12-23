import { createHash } from "node:crypto";
import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { NextResponse, type NextRequest } from "next/server";
import type { AskSpan } from "@/lib/ask-ai";
import { getAuthedConvexClient } from "@/lib/convex-server";
import { failsByItself } from "@/lib/error-group-fix";
import { explainOnce } from "@/lib/explain-model";
import { openOwnConnection } from "@/lib/own-connection";
import { denyProjectAccess } from "@/lib/project-route-access";
import { consumeRateLimit, getJsonCache, setJsonCache } from "@/lib/redis-cache";
import { earlierEvidence, givesNoReason, NO_CAUSE, readRunCause, RUN_CAUSE_SYSTEM, runCausePrompt, type RunCause } from "@/lib/run-cause";
import { failedOrTimedOut } from "@/lib/step-fix";
import { getSpansForRun } from "@/lib/tinybird";
import { errorSignature } from "@/lib/trace-diff";

export const maxDuration = 30;

const KEEP_SECONDS = 30 * 86_400;
// Raise when RUN_CAUSE_SYSTEM changes, so answers from an older prompt are not shown.
const VERSION = 1;
/** Off unless the project is listed, or the value is "all". */
const switchedOn = (projectId: string) => (process.env.UNCOIL_RUN_CAUSE_PROJECTS ?? "").split(",").map((id) => id.trim()).some((id) => id === "all" || id === projectId);
type Saved = { found: RunCause; meta?: { updatedAt?: number } };
const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 32);

/**
 * The earlier step a failed step's error most likely comes from. Opening a run asks without `ask`: that shows a saved
 * answer or offers the button (`{ ask: true }`). With UNCOIL_RUN_CAUSE_AUTO=1 it also looks by itself, using one AI
 * check, the first time the project sees this error. The answer belongs to this run alone, because the same error can start in a different step elsewhere.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ projectId: string; runId: string }> }) {
  const { projectId, runId } = await params;
  const denied = await denyProjectAccess(request, projectId);
  if (denied) return denied;
  if (!switchedOn(projectId)) return NextResponse.json({ off: true });
  const body = await request.json().catch(() => null) as { stepId?: unknown; ask?: unknown } | null;
  const stepId = typeof body?.stepId === "string" ? body.stepId : "";

  const convex = await getAuthedConvexClient();
  const run = await convex.query(api.agentRuns.getByRunIdForViewer, { projectId: projectId as Id<"projects">, runId }).catch(() => null);
  if (!run) return NextResponse.json({ error: "Run not found" }, { status: 404 });

  const key = `uncoil:run-cause:v${VERSION}:${projectId}:${hash([runId, stepId])}`;
  const saved = await getJsonCache<Saved>(key);
  if (saved) return NextResponse.json(saved.found);

  const spans = await getSpansForRun(runId, projectId).catch(() => []);
  const failed = spans.find((span) => span.spanId === stepId);
  if (!failed || !failedOrTimedOut(failed)) return NextResponse.json({ error: "Pick a failed step of this run." }, { status: 422 });
  // The error already says the service refused or was down, so the advice for that error is the answer.
  if (failsByItself(failed)) return NextResponse.json({ off: true });
  // An error without a reason, or nothing readable before the failure: no model could name an earlier cause.
  if (givesNoReason(failed) || !earlierEvidence(spans as AskSpan[], stepId).length) return NextResponse.json(NO_CAUSE);

  const { own, stop } = await openOwnConnection(convex, projectId);
  // Nobody asked yet when a run is only opened, so what is wrong is said after the button is used.
  if (stop) return body?.ask === true ? stop : NextResponse.json({ ask: true });
  if (body?.ask !== true) {
    // A project's own key is only used when someone asks. Without Redis the first sighting can't be known, so nothing is spent.
    const first = process.env.UNCOIL_RUN_CAUSE_AUTO === "1" && !own && await consumeRateLimit(`uncoil:run-cause-seen:v${VERSION}:${projectId}:${hash(errorSignature(failed))}`, 1, 1, KEEP_SECONDS).then((seen) => seen.allowed, () => false);
    if (!first) return NextResponse.json({ ask: true });
  }

  const reply = await explainOnce(convex, projectId, own, { label: "Run cause", system: RUN_CAUSE_SYSTEM, user: runCausePrompt(spans as AskSpan[], stepId), readable: (text) => Boolean(readRunCause(text, spans as AskSpan[], stepId)) });
  if ("status" in reply && reply.status === 403 && body?.ask !== true) return NextResponse.json({ ask: true });
  if ("status" in reply) return NextResponse.json(reply.body, { status: reply.status });
  const found = readRunCause(reply.text, spans as AskSpan[], stepId);
  if (!found) return NextResponse.json({ error: "Couldn't look for the cause right now. Try again in a minute." }, { status: 502 });
  await setJsonCache<Saved>(key, { found }, KEEP_SECONDS);
  return NextResponse.json(found);
}
