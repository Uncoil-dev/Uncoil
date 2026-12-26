import { NextRequest, NextResponse } from "next/server";
import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { getAuthedConvexClient } from "@/lib/convex-server";
import { reportHandledError } from "@/lib/crash-report";
import { denyProjectAccess } from "@/lib/project-route-access";
import { parseRange, RANGE_DAYS, type ProjectNote } from "@/lib/projects-overview";
import { readProjectNote } from "@/lib/projects-overview-data";
import { getJsonCache, isFreshCache, setJsonCache } from "@/lib/redis-cache";

const FRESH_MS = 10 * 60_000;

/** A fix that worked, or a prompt change that moved the time per run: the parts of a project's sentence that need reads of their own. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const denied = await denyProjectAccess(request, projectId);
  if (denied) return denied;
  const range = parseRange(request.nextUrl.searchParams.get("range")) ?? "24h";
  const key = `analytics:overview-note:${projectId}:${range}`;
  try {
    const kept = await getJsonCache<ProjectNote & { meta: { updatedAt: number } }>(key);
    if (kept && isFreshCache(kept, FRESH_MS)) return NextResponse.json(kept);
    const convex = await getAuthedConvexClient();
    const resolvedAt = await convex.query(api.errorGroups.listResolved, { projectId: projectId as Id<"projects"> });
    const answer = { ...(await readProjectNote(projectId, Date.now() - RANGE_DAYS[range] * 86_400_000, resolvedAt)), meta: { updatedAt: Date.now() } };
    await setJsonCache(key, answer, FRESH_MS / 1000);
    return NextResponse.json(answer);
  } catch (error) {
    await reportHandledError("GET /api/projects/[projectId]/overview-note", error);
    return NextResponse.json({ error: "Trace data is temporarily unavailable. Try again in a moment." }, { status: 503 });
  }
}
