import { NextResponse, type NextRequest } from "next/server";
import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { isAuthenticated } from "@/lib/auth-server";
import { getAuthedConvexClient } from "@/lib/convex-server";
import { reportHandledError } from "@/lib/crash-report";
import { buildSampleSpans, SAMPLE_ENVIRONMENT } from "@/lib/demo/sample-data";
import { deleteSpansByEnvironment, ingestSpanRows, sampleDataCounts } from "@/lib/tinybird";

async function denyNonAdmin(projectId: string) {
  if (!(await isAuthenticated())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const convex = await getAuthedConvexClient();
  const project = await convex.query(api.projects.getProjectForAdmin, { projectId: projectId as Id<"projects"> }).catch(() => null);
  return project ? null : NextResponse.json({ error: "Only project admins can change sample data." }, { status: 403 });
}

/**
 * Fills an empty project with labelled sample runs (environment "sample"). They are stored as trace steps only:
 * no run summaries, alerts, emails or usage counts are created, and "first trace received" is not triggered.
 */
export async function POST(_request: NextRequest, { params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const denied = await denyNonAdmin(projectId);
  if (denied) return denied;
  try {
    const { sample, total } = await sampleDataCounts(projectId, SAMPLE_ENVIRONMENT);
    if (total > sample) return NextResponse.json({ error: "This project already has real traces, so sample data is not added." }, { status: 409 });
    if (sample > 0) return NextResponse.json({ ok: true, added: 0 });
    const spans = buildSampleSpans(projectId);
    await ingestSpanRows(spans);
    return NextResponse.json({ ok: true, added: spans.length });
  } catch (error) {
    await reportHandledError("POST /api/projects/[projectId]/sample-data", error);
    return NextResponse.json({ error: "Sample data could not be added. Try again in a moment." }, { status: 503 });
  }
}

/** Removes the sample runs and nothing else. */
export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const denied = await denyNonAdmin(projectId);
  if (denied) return denied;
  try {
    await deleteSpansByEnvironment(projectId, SAMPLE_ENVIRONMENT);
    return NextResponse.json({ ok: true });
  } catch (error) {
    await reportHandledError("DELETE /api/projects/[projectId]/sample-data", error);
    return NextResponse.json({ error: "Sample data could not be removed. Try again in a moment." }, { status: 503 });
  }
}
