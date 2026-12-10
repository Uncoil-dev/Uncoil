import { NextRequest, NextResponse } from "next/server";
import { reportHandledError } from "@/lib/crash-report";
import { errorGroupOfRun } from "@/lib/fix-check";
import { denyProjectAccess } from "@/lib/project-route-access";
import { pickSimilarFilter } from "@/lib/similar-runs";
import { pathIdOfRun } from "@/lib/tinybird";

/** The Tracing filter that lists runs like this one: same failing step and error, or the same step path. No model call. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ projectId: string; runId: string }> }) {
  const { projectId, runId } = await params;
  const denied = await denyProjectAccess(request, projectId);
  if (denied) return denied;
  try {
    const errorGroup = await errorGroupOfRun(projectId, runId);
    const filter = pickSimilarFilter({ errorGroup, path: errorGroup ? null : await pathIdOfRun(projectId, runId) });
    return NextResponse.json({ filter });
  } catch (error) {
    await reportHandledError("GET /api/projects/[projectId]/runs/[runId]/similar", error);
    return NextResponse.json({ error: "Similar runs are temporarily unavailable. Try again in a moment." }, { status: 503 });
  }
}
