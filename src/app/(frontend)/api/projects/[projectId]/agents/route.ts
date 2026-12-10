import { NextRequest, NextResponse } from "next/server";
import { agentTableRange } from "@/lib/agent-table";
import { reportHandledError } from "@/lib/crash-report";
import { denyProjectAccess } from "@/lib/project-route-access";
import { traceAgentTable } from "@/lib/tinybird";
import { parseTraceFilters } from "@/lib/trace-filters";

/** The busiest agents (by trace name) over the last 7 days: runs, cost, error rate and p50/p99 duration. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const denied = await denyProjectAccess(request, projectId);
  if (denied) return denied;
  const range = agentTableRange();
  try {
    const agents = await traceAgentTable(projectId, parseTraceFilters(new URLSearchParams({ from: String(range.fromMs), to: String(range.toMs) }), range.toMs));
    return NextResponse.json({ agents, range }, { headers: { "Cache-Control": "private, max-age=300" } });
  } catch (error) {
    await reportHandledError("GET /api/projects/[projectId]/agents", error);
    return NextResponse.json({ error: "Agent data is temporarily unavailable. Try again in a moment." }, { status: 503 });
  }
}
