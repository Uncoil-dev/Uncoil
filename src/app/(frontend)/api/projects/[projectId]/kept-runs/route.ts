import { NextResponse, type NextRequest } from "next/server";
import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { isAuthenticated } from "@/lib/auth-server";
import { getAuthedConvexClient } from "@/lib/convex-server";
import { reportHandledError } from "@/lib/crash-report";
import { readKeptRun } from "@/lib/kept-run";
import { keptRunSpans } from "@/lib/kept-run-spans";
import { planLimitResponse, refundPlanUsage } from "@/lib/plan-limits-server";
import { claimOnce, consumeRateLimit, extendClaim, releaseClaim } from "@/lib/redis-cache";
import { MAX_SPANS_PER_WRITE, persistSpans } from "@/lib/span-pipeline";

const MAX_BODY_BYTES = 1024 * 1024;
const RUNS_PER_HOUR = 20;
const SAVING_SECONDS = 2 * 60;
const SAVED_SECONDS = 7 * 24 * 60 * 60;

const fail = (error: string, status: number) => NextResponse.json({ error }, { status });

/**
 * Saves a run made from a log someone pasted into the log checker. It counts as normal steps of the plan, but does not mark the
 * project as connected: no agent has sent anything yet.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  if (!(await isAuthenticated())) return fail("Sign in to save this run.", 401);
  const convex = await getAuthedConvexClient();
  const project = await convex.query(api.projects.getProjectForAdmin, { projectId: projectId as Id<"projects"> }).catch(() => null);
  if (!project) return fail("Only an admin of this project can save a run to it. Pick another project.", 403);

  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) return fail("This run is too large to save.", 413);
  const text = await request.text();
  if (new TextEncoder().encode(text).byteLength > MAX_BODY_BYTES) return fail("This run is too large to save.", 413);
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return fail("This run could not be read.", 422);
  }
  const run = readKeptRun(body);
  if (!run) return fail("This run could not be read.", 422);

  const claim = `kept-run:${project._id}:${run.id}`;
  let claimed = false;
  try {
    const quota = await consumeRateLimit(`kept-runs:${project._id}`, 1, RUNS_PER_HOUR, 60 * 60);
    if (!quota.allowed) return fail("That is a lot of runs in one hour. Try again later.", 429);
    claimed = await claimOnce(claim, SAVING_SECONDS);
  } catch (error) {
    await reportHandledError("POST /api/projects/[projectId]/kept-runs limits", error);
    return fail("The run could not be saved. Try again in a moment.", 503);
  }
  // Pressed twice, or the first answer got lost.
  if (!claimed) return NextResponse.json({ ok: true, runId: run.id });

  const spans = keptRunSpans(run, project._id);
  const account = { ...project, ownerId: project.ownerId ?? undefined };
  const countedAt = new Date();
  const reserved = { day: false, month: false };
  const overLimit = await planLimitResponse(account, spans.length, countedAt, reserved);
  if (overLimit) {
    await releaseClaim(claim);
    return overLimit;
  }
  let notSaved = 0;
  try {
    for (let at = 0; at < spans.length; at += MAX_SPANS_PER_WRITE) notSaved += (await persistSpans(spans.slice(at, at + MAX_SPANS_PER_WRITE))).size;
    if (notSaved === spans.length) throw new Error("Storage refused every step");
  } catch (error) {
    await refundPlanUsage(account, spans.length, countedAt, reserved);
    await releaseClaim(claim);
    await reportHandledError("POST /api/projects/[projectId]/kept-runs", error);
    return fail("The run could not be saved. Try again in a moment.", 503);
  }
  await extendClaim(claim, SAVED_SECONDS);
  await refundPlanUsage(account, notSaved, countedAt, reserved);
  return NextResponse.json({ ok: true, runId: run.id, notSaved });
}
