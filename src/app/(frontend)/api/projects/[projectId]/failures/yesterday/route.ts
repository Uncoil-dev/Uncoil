import { NextRequest, NextResponse } from "next/server";
import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { getAuthedConvexClient } from "@/lib/convex-server";
import { reportHandledError } from "@/lib/crash-report";
import { dailyFailureDigest, dailyWindows, summarizeDay } from "@/lib/daily-failures";
import { applyResolutions, type ResolvedAtBySignature } from "@/lib/error-group-resolution";
import { denyProjectAccess } from "@/lib/project-route-access";
import { traceErrorGroups, traceStats } from "@/lib/tinybird";
import { parseTraceFilters } from "@/lib/trace-filters";

/** Yesterday's briefing: run, failure-rate and cost change plus the top failure groups (whole UTC day), with users hit, the day-before count and a likely fix. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const denied = await denyProjectAccess(request, projectId);
  if (denied) return denied;
  const window = dailyWindows();
  const filtersFor = (range: { fromMs: number; toMs: number }) =>
    parseTraceFilters(new URLSearchParams({ from: String(range.fromMs), to: String(range.toMs) }), range.toMs);
  // Only problems that ended a run: an error a run got past is not on the list.
  const failedRuns = (range: { fromMs: number; toMs: number }) => ({ ...filtersFor(range), failedOnly: true });
  try {
    const [resolvedAt, yesterday, before, totalsYesterday, totalsBefore] = await Promise.all([
      loadResolutions(projectId),
      traceErrorGroups(projectId, failedRuns(window.yesterday)),
      traceErrorGroups(projectId, failedRuns(window.before)),
      traceStats(projectId, filtersFor(window.yesterday)),
      traceStats(projectId, filtersFor(window.before)),
    ]);
    const open = applyResolutions(yesterday.groups, resolvedAt, true);
    const digest = dailyFailureDigest(open, before.groups, { day: window.day, ...window.yesterday }, 3, summarizeDay(totalsYesterday, totalsBefore));
    return NextResponse.json(digest, { headers: { "Cache-Control": "private, max-age=300" } });
  } catch (error) {
    await reportHandledError("GET /api/projects/[projectId]/failures/yesterday", error);
    return NextResponse.json({ error: "Failure data is temporarily unavailable. Try again in a moment." }, { status: 503 });
  }
}

/** Resolve times for the project; none when the lookup fails, so the digest still loads. */
async function loadResolutions(projectId: string): Promise<ResolvedAtBySignature> {
  try {
    const convex = await getAuthedConvexClient();
    return await convex.query(api.errorGroups.listResolved, { projectId: projectId as Id<"projects"> });
  } catch (error) {
    await reportHandledError("GET /api/projects/[projectId]/failures/yesterday resolutions", error);
    return {};
  }
}
