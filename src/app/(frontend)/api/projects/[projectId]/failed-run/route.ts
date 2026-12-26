import { NextRequest, NextResponse } from "next/server";
import { reportHandledError } from "@/lib/crash-report";
import { denyProjectAccess } from "@/lib/project-route-access";
import { readFailedRun } from "@/lib/projects-overview-data";

/** One failed run for the top of the All projects page: its steps as a short row, and the prompt that hands over the fix. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const denied = await denyProjectAccess(request, projectId);
  if (denied) return denied;
  const run = request.nextUrl.searchParams.get("run"), step = request.nextUrl.searchParams.get("step");
  if (!run || !step) return NextResponse.json({ error: "Missing query parameter: run and step are needed." }, { status: 400 });
  try {
    const details = await readFailedRun(projectId, run, step);
    return details ? NextResponse.json(details) : NextResponse.json({ error: "Run not found" }, { status: 404 });
  } catch (error) {
    await reportHandledError("GET /api/projects/[projectId]/failed-run", error);
    return NextResponse.json({ error: "Trace data is temporarily unavailable. Try again in a moment." }, { status: 503 });
  }
}
