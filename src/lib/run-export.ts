import { redactString } from "./redaction";

/** Keys whose values are never sent out, whatever they hold. Matched case-insensitively against the key name. */
const SECRET_KEY = /(authorization|api[_-]?key|apikey|secret|password|passwd|token|cookie|credential|private[_-]?key|signature)/i;

const MAX_DEPTH = 8;
const MAX_STRING = 20_000;
const MAX_SPANS = 500;

export type ExportRun = {
  runId: string;
  status: string;
  spanCount: number;
  totalCostUsd: number;
  startedAt: string;
  finishedAt?: string;
  primaryModel?: string;
  sessionId?: string;
  environment?: string;
  release?: string;
  errorCount?: number;
};

export type RedactionSettings = { redactionEnabled?: boolean; redactionRules?: string[] };

/**
 * Walks any JSON-like value: drops entries whose key looks like a secret and scrubs sensitive text in strings.
 * The key "api_key" rule always runs, even when the project switched redaction off, because this data leaves Uncoil.
 */
export function scrubValue(value: unknown, settings: RedactionSettings, depth = 0): unknown {
  if (typeof value === "string") {
    const rules = settings.redactionEnabled === false ? ["api_key"] : settings.redactionRules;
    const clipped = value.length > MAX_STRING ? `${value.slice(0, MAX_STRING)}…` : value;
    return redactString(clipped, rules);
  }
  if (value === null || typeof value !== "object") return value;
  if (depth >= MAX_DEPTH) return "[truncated]";
  if (Array.isArray(value)) return value.map((item) => scrubValue(item, settings, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    if (SECRET_KEY.test(key)) continue;
    out[key] = scrubValue(item, settings, depth + 1);
  }
  return out;
}

/** Span input, output and metadata arrive as JSON text; parse it so receivers get structure, and scrub it either way. */
function scrubJsonText(raw: unknown, settings: RedactionSettings): unknown {
  if (typeof raw !== "string" || raw === "") return raw ?? null;
  try {
    return scrubValue(JSON.parse(raw), settings);
  } catch {
    return scrubValue(raw, settings);
  }
}

const PLAIN_SPAN_FIELDS = ["spanId", "parentSpanId", "spanType", "modelId", "toolName", "latencyMs", "costUsd", "inputTokens", "outputTokens", "ttftMs", "retryCount", "errorType", "timedOut", "createdAt"] as const;

/** Only named fields leave Uncoil: new columns added later stay private until they are added here on purpose. */
export function buildSpanExport(span: Record<string, unknown>, settings: RedactionSettings) {
  const out: Record<string, unknown> = {};
  for (const key of PLAIN_SPAN_FIELDS) if (span[key] !== undefined) out[key] = span[key];
  out.input = scrubJsonText(span.input, settings);
  out.output = scrubJsonText(span.output, settings);
  out.metadata = scrubJsonText(span.metadata, settings);
  out.errorMessage = typeof span.errorMessage === "string" ? scrubValue(span.errorMessage, settings) : null;
  out.stackTrace = typeof span.stackTrace === "string" && span.stackTrace ? scrubValue(span.stackTrace, settings) : null;
  return out;
}

/** The message POSTed to the owner's endpoint when they send a run. */
export function buildRunExport(args: { projectId: string; run: ExportRun; spans: Record<string, unknown>[]; settings: RedactionSettings; dashboardUrl: string; at: string }) {
  const { run } = args;
  const spans = args.spans.slice(0, MAX_SPANS);
  return {
    event: "run.exported",
    projectId: args.projectId,
    exportedAt: args.at,
    dashboardUrl: args.dashboardUrl,
    run: {
      id: run.runId,
      status: run.status,
      spanCount: run.spanCount,
      totalCostUsd: run.totalCostUsd,
      startedAt: run.startedAt,
      finishedAt: run.finishedAt ?? null,
      primaryModel: run.primaryModel ?? null,
      sessionId: run.sessionId ?? null,
      environment: run.environment ?? null,
      release: run.release ?? null,
      errorCount: run.errorCount ?? 0,
    },
    spans: spans.map((span) => buildSpanExport(span, args.settings)),
    spansTruncated: args.spans.length > MAX_SPANS,
  };
}
