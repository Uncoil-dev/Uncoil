import { NextRequest, NextResponse } from "next/server";
import { reportHandledError } from "@/lib/crash-report";
import { denyProjectAccess } from "@/lib/project-route-access";
import { VERSION_AGENT_LIMIT, VERSION_LIMIT, resolveTraceFlowFilters, traceAgentVersions } from "@/lib/tinybird";
import { parseTraceFilters } from "@/lib/trace-filters";

/** Each agent's prompt versions in the Tracing page's time range, with how the matching runs did on each. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const denied = await denyProjectAccess(request, projectId);
  if (denied) return denied;

  // The chosen version itself is not a filter here, so the list keeps showing every version to switch between.
  const parsed = { ...parseTraceFilters(request.nextUrl.searchParams), version: undefined };
  try {
    const filters = await resolveTraceFlowFilters(projectId, parsed);
    const agents = await traceAgentVersions(projectId, filters);
    return NextResponse.json({ agents, limits: { versions: VERSION_LIMIT, agents: VERSION_AGENT_LIMIT }, range: { from: filters.fromMs, to: filters.toMs } });
  } catch (error) {
    await reportHandledError("GET /api/projects/[projectId]/traces/versions", error);
    return NextResponse.json({ error: "Prompt versions are temporarily unavailable. Try again in a moment." }, { status: 503 });
  }
}
