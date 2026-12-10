import { NextRequest, NextResponse } from "next/server";
import { demoFilter, demoPaths } from "@/lib/demo/demo-queries";
import { PATH_LIMIT, PATH_MAX_STEPS } from "@/lib/tinybird";
import { parseTraceFilters } from "@/lib/trace-filters";

// The public demo project's common paths, answered from the generated sample data.
export async function GET(request: NextRequest) {
  // The chosen path itself is not a filter here, so the list keeps showing every path to switch between.
  const filters = { ...parseTraceFilters(request.nextUrl.searchParams), path: undefined };
  return NextResponse.json({ ...demoPaths(demoFilter(filters)), limits: { paths: PATH_LIMIT, steps: PATH_MAX_STEPS }, range: { from: filters.fromMs, to: filters.toMs } });
}
