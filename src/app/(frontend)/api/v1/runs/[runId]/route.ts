import { reportHandledError } from "@/lib/crash-report";
import { projectForApiKeyRequest } from "@/lib/api-key-auth";
import { toRunSummary } from "@/lib/run-summary";
import { summarizeFailure } from "@/lib/run-failure";
import { getRunSummary, getSpansForRun } from "@/lib/tinybird";

/** Read-only summary of one run in the key's own project; a failed run also names its first failing step when the spans can be read. */
export async function GET(request: Request, context: { params: Promise<{ runId: string }> }) {
  const auth = await projectForApiKeyRequest(request);
  if ("error" in auth) return auth.error;

  const { runId } = await context.params;
  if (!runId || runId.length > 200) return Response.json({ error: "Run not found." }, { status: 404 });

  try {
    const row = await getRunSummary(auth.projectId, runId, { extras: ["firstErrorMessage"] });
    if (!row) return Response.json({ error: "Run not found." }, { status: 404 });
    const run = toRunSummary(row, auth.redactionRules);
    if (run.status !== "failed") return Response.json({ run, failure: null });
    let failure = null;
    try {
      failure = summarizeFailure(await getSpansForRun(runId, auth.projectId), auth.redactionRules);
    } catch (error) {
      // The run summary is still useful without the failing-step lookup, so degrade instead of failing the request.
      console.warn("GET /api/v1/runs/[runId]: failure lookup failed", error instanceof Error ? error.message : error);
    }
    return Response.json({ run, failure });
  } catch (error) {
    await reportHandledError("GET /api/v1/runs/[runId]", error);
    return Response.json({ error: "Run data is temporarily unavailable. Try again in a moment." }, { status: 503 });
  }
}
