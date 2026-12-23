import { reportHandledError } from "@/lib/crash-report";
import { projectForApiKeyRequest } from "@/lib/api-key-auth";
import { redactErrorText, redactRecord, redactString } from "@/lib/redaction";
import { getSpansForRun } from "@/lib/tinybird";

function limitParam(value: string | null) {
  if (value === null) return 100;
  if (!/^\d+$/.test(value)) return null;
  const parsed = Number(value);
  return parsed >= 1 && parsed <= 500 ? parsed : null;
}

/** Read-only list of one run's spans in the key's own project, oldest first, with the project's redaction rules applied. */
export async function GET(request: Request, { params }: { params: Promise<{ runId: string }> }) {
  const auth = await projectForApiKeyRequest(request);
  if ("error" in auth) return auth.error;

  const limit = limitParam(new URL(request.url).searchParams.get("limit"));
  if (limit === null) return Response.json({ error: "Invalid query. limit: 1-500." }, { status: 400 });

  const { runId } = await params;
  const rules = auth.redactionRules?.length ? auth.redactionRules : undefined;
  const redact = (value: unknown) => redactString(String(value ?? ""), rules);
  try {
    const rows = await getSpansForRun(runId, auth.projectId);
    if (rows.length === 0) return Response.json({ error: "Run not found" }, { status: 404 });
    const spans = rows.slice(0, limit).map((span) => ({
      spanId: span.spanId,
      parentSpanId: span.parentSpanId || null,
      type: span.spanType,
      toolName: span.toolName || null,
      modelId: span.modelId || null,
      latencyMs: Number(span.latencyMs),
      costUsd: Number(span.costUsd),
      inputTokens: Number(span.inputTokens ?? 0),
      outputTokens: Number(span.outputTokens ?? 0),
      createdAt: span.createdAt,
      input: redact(span.input),
      output: redact(span.output),
      errorType: span.errorType || null,
      errorMessage: span.errorMessage ? redactErrorText(String(span.errorMessage), rules) : null,
      metadata: span.metadata && typeof span.metadata === "object" ? redactRecord(span.metadata, rules) : {},
    }));
    return Response.json({ runId, total: rows.length, spans });
  } catch (error) {
    await reportHandledError("GET /api/v1/runs/[runId]/spans", error);
    return Response.json({ error: "Span data is temporarily unavailable. Try again in a moment." }, { status: 503 });
  }
}
