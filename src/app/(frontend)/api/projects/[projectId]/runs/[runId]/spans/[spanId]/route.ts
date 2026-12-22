import { isAuthenticated } from "@/lib/auth-server";
import { NextRequest, NextResponse } from "next/server";

import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { getAuthedConvexClient } from "@/lib/convex-server";
import { getSpansForRun } from "@/lib/tinybird";
import { hideErrorSecrets } from "../hide-error-secrets";
import { normalizeSpan } from "../normalize-span";

// Returns one span of a run. The run is checked against the project first, so a span id from
// another project or run is indistinguishable from a missing one.
export async function GET(
  _req: NextRequest,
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

    const span = (await getSpansForRun(runId, projectId)).find((row) => row.spanId === spanId);
    if (!span) {
      return NextResponse.json({ error: "Span not found" }, { status: 404 });
    }
    const [shown] = await hideErrorSecrets(projectId, [normalizeSpan(span)]);
    return NextResponse.json({ span: shown });
  } catch (error) {
    console.error("Failed to fetch span:", error);
    return NextResponse.json({ error: "Step data is temporarily unavailable." }, { status: 503 });
  }
}
