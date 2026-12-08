import { reportHandledError } from "@/lib/crash-report";
import { projectForApiKeyRequest } from "@/lib/api-key-auth";
import { runCostBreakdown } from "@/lib/run-cost-breakdown";
import { getSpansForRun } from "@/lib/tinybird";

/** Read-only cost breakdown of one run in the key's own project: per-step shares, repeated-call waste and context growth. */
export async function GET(request: Request, { params }: { params: Promise<{ runId: string }> }) {
  const auth = await projectForApiKeyRequest(request);
  if ("error" in auth) return auth.error;

  const { runId } = await params;
  try {
    const rows = await getSpansForRun(runId, auth.projectId);
    if (rows.length === 0) return Response.json({ error: "Run not found" }, { status: 404 });
    const breakdown = runCostBreakdown(
      rows.map((span) => ({
        spanId: span.spanId,
        parentSpanId: span.parentSpanId || undefined,
        spanType: span.spanType,
        name: span.toolName || span.modelId || span.spanType,
        createdAt: span.createdAt,
        input: String(span.input ?? ""),
        costUsd: Number(span.costUsd),
        inputTokens: Number(span.inputTokens ?? 0),
      })),
    );
    return Response.json({ runId, ...breakdown });
  } catch (error) {
    await reportHandledError("GET /api/v1/runs/[runId]/cost", error);
    return Response.json({ error: "Span data is temporarily unavailable. Try again in a moment." }, { status: 503 });
  }
}
