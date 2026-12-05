// Uncoil ingests OTLP traces only. Collectors and SDKs that share one endpoint across
// signals also post logs and metrics; answering those with a clear, spec-shaped response
// keeps them from retrying forever on an error.

type Signal = "logs" | "metrics";

const MESSAGES: Record<Signal, string> = {
  logs: "Uncoil ingests traces only; OTLP logs are not stored. Send traces to /api/otel/v1/traces.",
  metrics: "Uncoil ingests traces only; OTLP metrics are not stored. Send traces to /api/otel/v1/traces.",
};

const METRIC_POINT_KEYS = ["gauge", "sum", "histogram", "exponentialHistogram", "summary"] as const;

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function countRejected(signal: Signal, body: unknown): number {
  if (typeof body !== "object" || body === null) return 0;
  const root = body as Record<string, unknown>;
  let count = 0;
  if (signal === "logs") {
    for (const resource of asArray(root.resourceLogs)) {
      for (const scope of asArray((resource as Record<string, unknown>)?.scopeLogs)) {
        count += asArray((scope as Record<string, unknown>)?.logRecords).length;
      }
    }
    return count;
  }
  for (const resource of asArray(root.resourceMetrics)) {
    for (const scope of asArray((resource as Record<string, unknown>)?.scopeMetrics)) {
      for (const metric of asArray((scope as Record<string, unknown>)?.metrics)) {
        for (const key of METRIC_POINT_KEYS) {
          const kind = (metric as Record<string, unknown>)?.[key];
          count += asArray((kind as Record<string, unknown> | undefined)?.dataPoints).length;
        }
      }
    }
  }
  return count;
}

export async function unsupportedSignalResponse(request: Request, signal: Signal): Promise<Response> {
  const contentType = (request.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (contentType !== "application/json") {
    return Response.json(
      { error: `${MESSAGES[signal]} Set OTEL_EXPORTER_OTLP_PROTOCOL=http/json, or disable the ${signal} exporter.` },
      { status: 415 },
    );
  }
  let parsed: unknown = null;
  try {
    parsed = await request.json();
  } catch {
    parsed = null;
  }
  const rejected = countRejected(signal, parsed);
  const partialSuccess =
    signal === "logs"
      ? { rejectedLogRecords: String(rejected), errorMessage: MESSAGES.logs }
      : { rejectedDataPoints: String(rejected), errorMessage: MESSAGES.metrics };
  return Response.json({ partialSuccess }, { status: 200 });
}
