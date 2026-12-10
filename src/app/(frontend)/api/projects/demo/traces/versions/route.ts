import { NextRequest, NextResponse } from "next/server";
import { demoRuns } from "@/lib/demo/demo-project";
import { demoFilter, demoVersions } from "@/lib/demo/demo-queries";
import { VERSION_AGENT_LIMIT, VERSION_LIMIT } from "@/lib/tinybird";
import { parseTraceFilters } from "@/lib/trace-filters";

// The public demo project's prompt versions, answered from the generated sample data.
export async function GET(request: NextRequest) {
  // The chosen version itself is not a filter here, so the list keeps showing every version to switch between.
  const filters = { ...parseTraceFilters(request.nextUrl.searchParams), version: undefined };
  const range = demoRuns().filter((run) => run.startMs >= filters.fromMs && run.startMs <= filters.toMs);
  const agents = demoVersions(range, demoFilter(filters));
  return NextResponse.json({ agents, limits: { versions: VERSION_LIMIT, agents: VERSION_AGENT_LIMIT }, range: { from: filters.fromMs, to: filters.toMs } });
}
