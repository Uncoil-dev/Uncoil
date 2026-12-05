import { reportHandledError } from "@/lib/crash-report";
import { projectForApiKeyRequest } from "@/lib/api-key-auth";
import { toRunSummary } from "@/lib/run-summary";
import { getRunSummary } from "@/lib/tinybird";

/** Read-only summary of one run in the key's own project. */
export async function GET(request: Request, context: { params: Promise<{ runId: string }> }) {
  const auth = await projectForApiKeyRequest(request);
  if ("error" in auth) return auth.error;

  const { runId } = await context.params;
  if (!runId || runId.length > 200) return Response.json({ error: "Run not found." }, { status: 404 });

  try {
    const row = await getRunSummary(auth.projectId, runId, { extras: ["firstErrorMessage"] });
    if (!row) return Response.json({ error: "Run not found." }, { status: 404 });
    return Response.json({ run: toRunSummary(row, auth.redactionRules) });
  } catch (error) {
    await reportHandledError("GET /api/v1/runs/[runId]", error);
    return Response.json({ error: "Run data is temporarily unavailable. Try again in a moment." }, { status: 503 });
  }
}
