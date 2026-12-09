import { NextRequest, NextResponse } from "next/server";
import { reportHandledError } from "@/lib/crash-report";
import { denyProjectAccess } from "@/lib/project-route-access";
import { PATH_LIMIT, PATH_MAX_STEPS, resolveTraceFlowFilters, traceAgentPaths } from "@/lib/tinybird";
import { parseTraceFilters } from "@/lib/trace-filters";

/** The most common step paths through the runs matching the Tracing page's current filters. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const denied = await denyProjectAccess(request, projectId);
  if (denied) return denied;

  // The chosen path itself is not a filter here, so the list keeps showing every path to switch between.
  const parsed = { ...parseTraceFilters(request.nextUrl.searchParams), path: undefined };
  try {
    const filters = await resolveTraceFlowFilters(projectId, parsed);
    const result = await traceAgentPaths(projectId, filters);
    return NextResponse.json({ ...result, limits: { paths: PATH_LIMIT, steps: PATH_MAX_STEPS }, range: { from: filters.fromMs, to: filters.toMs } });
  } catch (error) {
    await reportHandledError("GET /api/projects/[projectId]/traces/paths", error);
    return NextResponse.json({ error: "Paths are temporarily unavailable. Try again in a moment." }, { status: 503 });
  }
}
