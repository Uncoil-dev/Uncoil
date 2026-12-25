import { after, type NextRequest } from "next/server";
import { labelRunsNow } from "@/inngest/run-labels";
import { privateJson } from "@/lib/private-json";
import { denyProjectAccess } from "@/lib/project-route-access";
import { redactCredentialShapes } from "@/lib/redaction";
import { failureImpact } from "@/lib/tinybird";

const DAY_MS = 86_400_000;
const MAX_RANGE_MS = 90 * DAY_MS;

/** Failure types for the project with their impact, for `from`..`to` in ms (default: the last 24 hours, at most 90 days). */
export async function GET(request: NextRequest, { params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const denied = await denyProjectAccess(request, projectId);
  if (denied) return denied;
  const now = Date.now();
  const read = (name: string, fallback: number) => {
    const value = Number(request.nextUrl.searchParams.get(name));
    return Number.isFinite(value) && value > 0 ? value : fallback;
  };
  const to = Math.min(read("to", now), now);
  const from = Math.max(Math.min(read("from", to - DAY_MS), to - 60_000), to - MAX_RANGE_MS);
  try {
    const impact = await failureImpact(projectId, from, to);
    if (impact.pending.ready) after(() => labelRunsNow(projectId));
    // Reasons can quote an error that was stored before secrets were hidden on arrival.
    const runs = impact.runs.map((run) => ({ ...run, evidence: redactCredentialShapes(run.evidence) }));
    return privateJson({ from, to, ...impact, runs });
  } catch (error) {
    console.error("Failure impact failed", error);
    return privateJson({ error: "Failure types are temporarily unavailable. Try again." }, { status: 503 });
  }
}
