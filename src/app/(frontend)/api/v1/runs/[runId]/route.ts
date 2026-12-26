import { reportHandledError } from "@/lib/crash-report";
import { projectForApiKeyRequest } from "@/lib/api-key-auth";
import { toRunSummary } from "@/lib/run-summary";
import { api } from "convex/_generated/api";
import { getConvexClient } from "@/lib/convex";
import { hashApiKey } from "@/lib/api-keys";
import { fingerprintOfFailure, summarizeFailure } from "@/lib/run-failure";
import { getRunSummary, getSpansForRun } from "@/lib/tinybird";

/** The newest fix note saved for the same failure in this project, or null. A lookup problem never fails the run request. */
async function knownFix(request: Request, fingerprint: string) {
  try {
    const notes = await getConvexClient().query(api.fixes.listByFingerprint, { apiKeyHash: hashApiKey(request.headers.get("authorization")!.slice(7).trim()), fingerprint });
    const latest = notes?.[0];
    return latest ? { note: latest.note, runId: latest.runId ?? null, createdAt: new Date(latest.createdAt).toISOString() } : null;
  } catch { return null; }
}

/** Read-only summary of one run in the key's own project; a failed run also names the step whose error ended it when the spans can be read, and any fix note saved for the same failure. */
export async function GET(request: Request, context: { params: Promise<{ runId: string }> }) {
  const auth = await projectForApiKeyRequest(request);
  if ("error" in auth) return auth.error;

  const { runId } = await context.params;
  if (!runId || runId.length > 200) return Response.json({ error: "Run not found." }, { status: 404 });

  try {
    const row = await getRunSummary(auth.projectId, runId, { extras: ["firstErrorMessage", "running"] });
    if (!row) return Response.json({ error: "Run not found." }, { status: 404 });
    const run = toRunSummary(row, auth.redactionRules);
    if (run.status !== "failed") return Response.json({ run, failure: null, known_fix: null });
    let failure = null;
    try {
      failure = summarizeFailure(await getSpansForRun(runId, auth.projectId), auth.redactionRules);
    } catch (error) {
      // The run summary is still useful without the failing-step lookup, so degrade instead of failing the request.
      console.warn("GET /api/v1/runs/[runId]: failure lookup failed", error instanceof Error ? error.message : error);
    }
    return Response.json({ run, failure, known_fix: failure ? await knownFix(request, fingerprintOfFailure(failure)) : null });
  } catch (error) {
    await reportHandledError("GET /api/v1/runs/[runId]", error);
    return Response.json({ error: "Run data is temporarily unavailable. Try again in a moment." }, { status: 503 });
  }
}
