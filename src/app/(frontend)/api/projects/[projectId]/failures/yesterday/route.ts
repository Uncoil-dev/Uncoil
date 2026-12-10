import { NextRequest, NextResponse } from "next/server";
import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { getAuthedConvexClient } from "@/lib/convex-server";
import { reportHandledError } from "@/lib/crash-report";
import { dailyFailureDigest, dailyWindows } from "@/lib/daily-failures";
import { applyResolutions, type ResolvedAtBySignature } from "@/lib/error-group-resolution";
import { denyProjectAccess } from "@/lib/project-route-access";
import { traceErrorGroups } from "@/lib/tinybird";
import { parseTraceFilters } from "@/lib/trace-filters";

/** Yesterday's top failure groups (whole UTC day), with users hit, the day-before count and a likely fix. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const denied = await denyProjectAccess(request, projectId);
  if (denied) return denied;
  const window = dailyWindows();
  const filtersFor = (range: { fromMs: number; toMs: number }) =>
    parseTraceFilters(new URLSearchParams({ from: String(range.fromMs), to: String(range.toMs) }), range.toMs);
  try {
    const [resolvedAt, yesterday, before] = await Promise.all([
      loadResolutions(projectId),
      traceErrorGroups(projectId, filtersFor(window.yesterday)),
      traceErrorGroups(projectId, filtersFor(window.before)),
    ]);
    const open = applyResolutions(yesterday.groups, resolvedAt, true);
    const digest = dailyFailureDigest(open, before.groups, { day: window.day, ...window.yesterday });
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
