import { isAuthenticated } from "@/lib/auth-server";
import { NextRequest, NextResponse } from "next/server";

import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { accessKey, rememberAccess } from "@/lib/access-cache";
import { getAuthedConvexClient } from "@/lib/convex-server";
import { normalizeSpan } from "@/lib/span-normalize";
import { getSpansForRun } from "@/lib/tinybird";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ projectId: string; runId: string; spanId: string }> },
) {
  const { projectId, runId, spanId } = await params;
  if (!(await isAuthenticated())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const convex = await getAuthedConvexClient();
    const run = await convex.query(api.agentRuns.getByRunIdForViewer, {
      projectId: projectId as Id<"projects">,
      runId,
    });
    if (!run) {
      return NextResponse.json({ error: "Run not found" }, { status: 404 });
    }
    rememberAccess(accessKey(req, "run", projectId, runId));

    const span = (await getSpansForRun(runId, projectId)).find((row) => row.spanId === spanId);
    if (!span) {
      return NextResponse.json({ error: "Span not found" }, { status: 404 });
    }
    return NextResponse.json({ span: normalizeSpan(span) });
  } catch (error) {
    console.error("Failed to fetch span:", error);
    return NextResponse.json({ error: "Step data is temporarily unavailable." }, { status: 503 });
  }
}
