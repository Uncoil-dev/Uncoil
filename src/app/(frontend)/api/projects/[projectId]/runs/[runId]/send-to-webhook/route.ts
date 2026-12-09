import { isAuthenticated } from "@/lib/auth-server";
import { NextRequest, NextResponse } from "next/server";

import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { getAuthedConvexClient } from "@/lib/convex-server";
import { consumeRateLimit } from "@/lib/redis-cache";
import { getSpansForRun } from "@/lib/tinybird";
import { normalizeSpan } from "../spans/normalize-span";

export const maxDuration = 30;

const PER_MINUTE = 6;

/** Sends one run and its steps to the project's saved endpoint. The address and secret stay inside Convex. */
export async function POST(_req: NextRequest, { params }: { params: Promise<{ projectId: string; runId: string }> }) {
  const { projectId, runId } = await params;
  if (!(await isAuthenticated())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    if (!(await consumeRateLimit(`uncoil:run-webhook:min:${projectId}`, 1, PER_MINUTE, 60)).allowed) {
      return NextResponse.json({ error: "Too many sends. Wait a minute and try again." }, { status: 429 });
    }
  } catch {
    // Without Redis there is no counter; the endpoint's own limits still apply.
  }

  const convex = await getAuthedConvexClient();
  const convexProjectId = projectId as Id<"projects">;
  const run = await convex.query(api.agentRuns.getByRunIdForViewer, { projectId: convexProjectId, runId });
  if (!run) return NextResponse.json({ error: "Run not found" }, { status: 404 });
  const settings = await convex.query(api.runWebhook.getSettings, { projectId: convexProjectId });
  if (!settings?.configured) return NextResponse.json({ error: "Add an endpoint in project settings first." }, { status: 400 });

  let spans;
  try {
    spans = (await getSpansForRun(runId, projectId)).map(normalizeSpan);
  } catch (error) {
    console.error("Send to endpoint: span read failed:", error);
    return NextResponse.json({ error: "Step data is temporarily unavailable." }, { status: 503 });
  }

  try {
    const result = await convex.action(api.runWebhook.send, { projectId: convexProjectId, runId, spans });
    if (!result.ok) return NextResponse.json({ ok: false, error: result.error ?? "The endpoint did not accept the run." }, { status: 502 });
    return NextResponse.json({ ok: true, host: settings.host });
  } catch (error) {
    console.error("Send to endpoint failed:", error);
    return NextResponse.json({ error: "Could not send the run." }, { status: 500 });
  }
}
