import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { UNCOIL_REGION_HOSTS, type SpanData, type UncoilRegion } from "./index";
import { resolveCaptureContent, stripSpanContent } from "./privacy";

export type ImportFormat = "gateway-json" | "portkey-json" | "langfuse-json" | "langsmith-json" | "usage-csv" | "otlp-json";

export interface ImportOptions {
  /** Export layout; defaults to a gateway log export. */
  format?: ImportFormat;
  apiKey?: string;
  region?: UncoilRegion;
  host?: string;
  /** Count and map rows without sending anything. */
  dryRun?: boolean;
}

export interface ImportSummary {
  rows: number;
  sent: number;
  failed: number;
  skipped: number;
  dryRun: boolean;
  /** Distinct trace ids, set for OTLP files. */
  traces?: number;
}

type Row = Record<string, unknown>;

/** Splits CSV text into rows of cells; handles quoted cells, doubled quotes and newlines inside quotes. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.some((x) => x !== "")) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x !== "")) rows.push(row);
  return rows;
}

/** Reads a log export: a JSON array, an object with a `data`, `rows`, `requests` or `runs` array, JSON lines, or CSV with a header row. */
export function parseGatewayExport(text: string): Row[] {
  const trimmed = text.replace(/^﻿/, "").trim();
  if (!trimmed) return [];
  if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (Array.isArray(parsed)) return parsed as Row[];
      const inner = (parsed as Row).data ?? (parsed as Row).rows ?? (parsed as Row).requests ?? (parsed as Row).runs;
      return Array.isArray(inner) ? (inner as Row[]) : [parsed as Row];
    } catch {
      return trimmed.split(/\r?\n/).filter(Boolean).map((line) => JSON.parse(line) as Row);
    }
  }
  const [header, ...rest] = parseCsv(trimmed);
  return rest.map((cells) => Object.fromEntries(header.map((name, i) => [name.trim(), cells[i] ?? ""])));
}

const pick = (row: Row, ...keys: string[]): unknown => {
  for (const key of keys) if (row[key] !== undefined && row[key] !== null && row[key] !== "") return row[key];
  return undefined;
};
const num = (value: unknown): number | undefined => {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  return Number.isFinite(n) ? n : undefined;
};
const text = (value: unknown): string | undefined => (value === undefined ? undefined : String(value));
/** Request and response bodies arrive as objects in JSON exports and as JSON text in CSV exports. */
const body = (value: unknown): unknown => {
  if (typeof value !== "string") return value;
  try { return JSON.parse(value); } catch { return value; }
};
const objectOf = (value: unknown): Row => {
  const parsed = body(value);
  return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Row) : {};
};

/** Property names that hold a session id. Helicone stores its Helicone-Session-Id header under its own name. */
const SESSION_KEYS = ["Helicone-Session-Id", "Session-Id", "session_id"];

/** Turns one exported row into an Uncoil span, or null when it has no request id. Helicone's CSV export has no request id column, so its response id stands in. Custom properties become metadata; the session and user properties become sessionId and endUserId. */
export function mapGatewayRow(row: Row): SpanData | null {
  const id = text(pick(row, "request_id", "id", "response_id"));
  if (!id) return null;
  const properties = objectOf(pick(row, "properties", "custom_properties", "request_properties"));
  const sessionId = text(pick(row, "session_id") ?? SESSION_KEYS.map((key) => properties[key]).find((v) => v !== undefined && v !== ""));
  const metadata = Object.fromEntries(Object.entries(properties).filter(([key]) => !SESSION_KEYS.includes(key)));
  const request = objectOf(pick(row, "request_body", "request"));
  const status = num(pick(row, "status", "response_status", "status_code"));
  const failed = status !== undefined && status >= 400;
  const createdAt = text(pick(row, "created_at", "request_created_at", "timestamp"));
  const inputTokens = num(pick(row, "prompt_tokens", "input_tokens"));
  const outputTokens = num(pick(row, "completion_tokens", "output_tokens"));
  return {
    spanId: `import_${id}`,
    runId: `import_${id}`,
    spanType: "llm_call",
    traceName: "Imported gateway request",
    modelId: text(pick(row, "model", "request_model", "response_model") ?? request.model),
    input: body(pick(row, "request_body", "request")),
    output: body(pick(row, "response_body", "response")),
    inputTokens,
    outputTokens,
    latencyMs: num(pick(row, "latency", "latency_ms", "delay_ms")),
    costUsd: num(pick(row, "cost", "cost_usd", "costUSD")),
    endUserId: text(pick(row, "user_id", "request_user_id", "user")),
    sessionId,
    createdAt: createdAt && !Number.isNaN(Date.parse(createdAt)) ? new Date(createdAt).toISOString() : undefined,
    errorType: failed ? "http_error" : undefined,
    errorMessage: failed ? `Request failed with status ${status}` : undefined,
    tags: ["gateway-import"],
    metadata: { ...metadata, source: "gateway-import" },
  };
}

/** Turns one row of a Portkey log export into an Uncoil span, or null when it has no id. Portkey records cost in cents and has its own field names; logs that share a trace id become one run, and the `_user` metadata key becomes the end user. */
export function mapPortkeyRow(row: Row): SpanData | null {
  const id = text(pick(row, "id"));
  const { _user, ...properties } = objectOf(row.metadata);
  const provider = pick(row, "ai_org", "ai_provider");
  // Portkey costs are cents in cost_currency; only USD can be stored as costUsd.
  const currency = text(pick(row, "cost_currency"));
  const cents = currency && currency.toUpperCase() !== "USD" ? undefined : num(row.cost);
  const span = mapGatewayRow({
    id, created_at: row.created_at, request: row.request, response: row.response, model: row.ai_model,
    input_tokens: pick(row, "req_units", "request_tokens"), output_tokens: pick(row, "res_units", "response_tokens"),
    latency_ms: row.response_time, status_code: row.response_status_code, user_id: _user,
    cost_usd: cents === undefined ? undefined : cents / 100,
    properties: provider === undefined ? properties : { ...properties, provider },
  });
  if (!span) return null;
  const trace = text(pick(row, "trace_id"));
  return { ...span, spanId: `import_portkey_${id}`, runId: `import_portkey_${trace ?? id}`, traceName: "Imported Portkey request", tags: ["portkey-import"], metadata: { ...span.metadata, source: "portkey-import" } };
}

/** Reads a timestamp as UTC; trace exports often write UTC times without a zone. */
const utc = (value: unknown): string | undefined => {
  const s = text(value)?.trim().replace(/^(\d{4}-\d\d-\d\d) /, "$1T");
  if (!s) return undefined;
  const ms = Date.parse(s.includes("T") && !/(Z|[+-]\d\d:?\d\d)$/i.test(s) ? `${s}Z` : s);
  return Number.isNaN(ms) ? undefined : new Date(ms).toISOString();
};
const elapsed = (start?: string, end?: string): number | undefined => (start && end ? Math.max(0, Date.parse(end) - Date.parse(start)) : undefined);
const STEP_TYPES: Record<string, string> = { generation: "llm_call", llm: "llm_call", tool: "tool_call", retriever: "retrieval", retrieval: "retrieval" };

/** Turns one observation of a Langfuse export (camelCase from the UI or API, snake_case from blob storage) into an Uncoil span, or null when it has no id. Observations keep their trace and parent, so each trace imports as one run with the same step tree. */
export function mapLangfuseRow(row: Row): SpanData | null {
  const id = text(pick(row, "id"));
  if (!id) return null;
  const parent = text(pick(row, "parentObservationId", "parent_observation_id"));
  const usage = objectOf(pick(row, "usageDetails", "usage_details", "usage"));
  const start = utc(pick(row, "startTime", "start_time", "timestamp"));
  const type = STEP_TYPES[text(pick(row, "type"))?.toLowerCase() ?? ""] ?? "agent";
  const name = text(pick(row, "name"));
  const failed = text(pick(row, "level"))?.toUpperCase() === "ERROR";
  return {
    spanId: `import_langfuse_${id}`,
    runId: `import_langfuse_${text(pick(row, "traceId", "trace_id")) ?? id}`,
    parentSpanId: parent ? `import_langfuse_${parent}` : undefined,
    spanType: type,
    traceName: text(pick(row, "traceName", "trace_name")) ?? (parent ? undefined : name),
    toolName: type === "tool_call" ? name : undefined,
    modelId: text(pick(row, "model", "providedModelName", "provided_model_name")),
    input: body(row.input),
    output: body(row.output),
    inputTokens: num(pick(usage, "input") ?? row.promptTokens),
    outputTokens: num(pick(usage, "output") ?? row.completionTokens),
    costUsd: num(pick(row, "calculatedTotalCost", "totalCost", "total_cost") ?? objectOf(pick(row, "costDetails", "cost_details")).total),
    latencyMs: elapsed(start, utc(pick(row, "endTime", "end_time"))),
    endUserId: text(pick(row, "userId", "user_id")),
    sessionId: text(pick(row, "sessionId", "session_id")),
    createdAt: start,
    errorType: failed ? "imported_error" : undefined,
    errorMessage: failed ? text(pick(row, "statusMessage", "status_message")) ?? "Step failed" : undefined,
    tags: ["langfuse-import"],
    metadata: { ...objectOf(row.metadata), ...(name ? { step: name } : {}), source: "langfuse-import" },
  };
}

/** Turns one run of a LangSmith export (the runs API or SDK list_runs written as JSON) into an Uncoil span, or null when it has no id. Runs keep their trace and parent run; the model, thread and user come from the run metadata. LangSmith's own session_id is the tracing project, so it is not used as the session. */
export function mapLangSmithRow(row: Row): SpanData | null {
  const id = text(pick(row, "id"));
  if (!id) return null;
  const extra = objectOf(row.extra);
  const meta = objectOf(extra.metadata);
  const params = objectOf(extra.invocation_params);
  const parent = text(pick(row, "parent_run_id"));
  const start = utc(row.start_time);
  const type = STEP_TYPES[text(pick(row, "run_type"))?.toLowerCase() ?? ""] ?? "agent";
  const name = text(pick(row, "name"));
  const error = text(pick(row, "error"));
  return {
    spanId: `import_langsmith_${id}`,
    runId: `import_langsmith_${text(pick(row, "trace_id")) ?? id}`,
    parentSpanId: parent ? `import_langsmith_${parent}` : undefined,
    spanType: type,
    traceName: parent ? undefined : name,
    toolName: type === "tool_call" ? name : undefined,
    modelId: text(pick(meta, "ls_model_name") ?? pick(params, "model", "model_name")),
    input: body(row.inputs),
    output: body(row.outputs),
    inputTokens: num(row.prompt_tokens),
    outputTokens: num(row.completion_tokens),
    costUsd: num(row.total_cost),
    latencyMs: elapsed(start, utc(row.end_time)),
    endUserId: text(pick(meta, "user_id")),
    sessionId: text(pick(meta, "thread_id", "session_id", "conversation_id")),
    createdAt: start,
    errorType: error ? "imported_error" : undefined,
    errorMessage: error,
    tags: ["langsmith-import"],
    metadata: { ...Object.fromEntries(Object.entries(meta).filter(([key]) => !key.startsWith("ls_"))), ...(name ? { step: name } : {}), source: "langsmith-import" },
  };
}

/** Turns one row of a provider usage CSV (timestamp, model, token counts, cost) into an Uncoil span, or null when it has no model. Usage rows have no request id, so the id comes from the row content plus its position, which keeps a re-import of the same file from creating duplicates. */
export function mapUsageRow(row: Row, index: number): SpanData | null {
  const modelId = text(pick(row, "model", "model_id", "model_name"));
  if (!modelId) return null;
  const when = text(pick(row, "timestamp", "date", "time", "created_at", "start_time"));
  const id = createHash("sha1").update(JSON.stringify([index, Object.values(row)])).digest("hex").slice(0, 16);
  return {
    spanId: `import_usage_${id}`,
    runId: `import_usage_${id}`,
    spanType: "llm_call",
    traceName: "Imported usage row",
    modelId,
    inputTokens: num(pick(row, "input_tokens", "prompt_tokens", "tokens_in")),
    outputTokens: num(pick(row, "output_tokens", "completion_tokens", "tokens_out")),
    costUsd: num(pick(row, "cost", "cost_usd", "total_cost")),
    createdAt: when && !Number.isNaN(Date.parse(when)) ? new Date(when).toISOString() : undefined,
    tags: ["usage-import"],
    metadata: { source: "usage-csv" },
  };
}

/** Ingest rejects a span without a timestamp, a latency, or an input or output; exports often lack them (usage CSVs never have a body), so fill them in before sending. */
function withRequiredFields(span: SpanData): SpanData {
  const hasBody = span.input !== undefined || span.output !== undefined;
  return { ...span, createdAt: span.createdAt ?? new Date().toISOString(), latencyMs: span.latencyMs ?? 0, ...(hasBody ? {} : { input: "" }) };
}

type OtlpDoc = { resourceSpans?: { resource?: unknown; scopeSpans?: { scope?: unknown; spans?: Row[] }[] }[] };

/** Counts the spans and distinct trace ids in an OTLP/JSON traces export. */
export function countOtlp(doc: OtlpDoc): { spans: number; traces: number } {
  const traces = new Set<string>();
  let spans = 0;
  for (const rs of doc.resourceSpans ?? []) for (const ss of rs.scopeSpans ?? []) for (const span of ss.spans ?? []) { spans++; traces.add(String(span.traceId ?? "")); }
  return { spans, traces: traces.size };
}

/** Splits an OTLP/JSON traces export into request bodies of at most `size` spans, keeping each span under its own resource and scope. */
export function batchOtlp(doc: OtlpDoc, size = 100): OtlpDoc[] {
  const batches: OtlpDoc[] = [];
  let current: OtlpDoc = { resourceSpans: [] };
  let count = 0;
  for (const rs of doc.resourceSpans ?? []) for (const ss of rs.scopeSpans ?? []) {
    const spans = ss.spans ?? [];
    for (let i = 0; i < spans.length; i += size) {
      let chunk = spans.slice(i, i + size);
      while (chunk.length) {
        if (count === size) { batches.push(current); current = { resourceSpans: [] }; count = 0; }
        const take = chunk.slice(0, size - count);
        current.resourceSpans!.push({ resource: rs.resource, scopeSpans: [{ scope: ss.scope, spans: take }] });
        count += take.length;
        chunk = chunk.slice(take.length);
      }
    }
  }
  if (count) batches.push(current);
  return batches;
}

/** Reads an OTLP/JSON traces file and posts it to /api/otel in batches of 100 spans. Protobuf files are not supported. */
async function runOtlpImport(file: string, options: ImportOptions): Promise<ImportSummary> {
  // These files are sent as they are, and any attribute can hold a prompt or an answer.
  if (!resolveCaptureContent()) throw new Error("UNCOIL_CAPTURE_CONTENT is off, and an OTLP file cannot be sent without its text, so nothing was sent. To import it with its text, set UNCOIL_CAPTURE_CONTENT=true for this one command.");
  let doc: OtlpDoc;
  try { doc = JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/, "")) as OtlpDoc; }
  catch (error) { throw new Error(`Could not read ${file} as OTLP JSON (protobuf files are not supported): ${(error as Error).message}`); }
  const { spans, traces } = countOtlp(doc);
  const summary: ImportSummary = { rows: spans, sent: 0, failed: 0, skipped: 0, dryRun: Boolean(options.dryRun), traces };
  if (options.dryRun) return summary;
  const apiKey = (options.apiKey || process.env.UNCOIL_API_KEY || "").trim();
  if (!apiKey) throw new Error("No API key was found. Set UNCOIL_API_KEY, run `npx \"@uncoil.dev/sdk\" login`, or pass --key. Use --dry-run to check the file without one.");
  const region = options.region ?? (/^uncoil_sk_live_us_/.test(apiKey) ? "us" : "eu");
  const host = (options.host || process.env.UNCOIL_HOST || UNCOIL_REGION_HOSTS[region]).replace(/\/$/, "");
  for (const batch of batchOtlp(doc)) {
    const size = countOtlp(batch).spans;
    try {
      const response = await fetch(`${host}/api/otel`, {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify(batch),
        signal: AbortSignal.timeout(30_000),
      });
      if (response.ok) summary.sent += size;
      else {
        summary.failed += size;
        if (response.status === 401 || response.status === 403) throw new Error(`Uncoil rejected the API key (HTTP ${response.status}). Nothing more was sent.`);
      }
    } catch (error) {
      if ((error as Error).message.startsWith("Uncoil rejected")) throw error;
      summary.failed += size;
    }
  }
  return summary;
}

/** Reads an export file and sends each row to ingest as one run. With dryRun it only counts. Throws an Error with a plain message when the file or key is unusable. */
export async function runImport(file: string, options: ImportOptions = {}): Promise<ImportSummary> {
  if (options.format === "otlp-json") return runOtlpImport(file, options);
  let rows: Row[];
  try { rows = parseGatewayExport(readFileSync(file, "utf8")); }
  catch (error) { throw new Error(`Could not read ${file}: ${(error as Error).message}`); }
  const mappers: Partial<Record<ImportFormat, (row: Row) => SpanData | null>> = { "portkey-json": mapPortkeyRow, "langfuse-json": mapLangfuseRow, "langsmith-json": mapLangSmithRow };
  const mapper = mappers[options.format ?? "gateway-json"] ?? mapGatewayRow;
  const spans = options.format === "usage-csv" ? rows.map(mapUsageRow) : rows.map((row) => mapper(row));
  const valid = spans.filter((span): span is SpanData => span !== null);
  const summary: ImportSummary = { rows: rows.length, sent: 0, failed: 0, skipped: spans.length - valid.length, dryRun: Boolean(options.dryRun) };
  if (options.dryRun) return summary;
  const apiKey = (options.apiKey || process.env.UNCOIL_API_KEY || "").trim();
  if (!apiKey) throw new Error("No API key was found. Set UNCOIL_API_KEY, run `npx \"@uncoil.dev/sdk\" login`, or pass --key. Use --dry-run to check the file without one.");
  const region = options.region ?? (/^uncoil_sk_live_us_/.test(apiKey) ? "us" : "eu");
  const host = (options.host || process.env.UNCOIL_HOST || UNCOIL_REGION_HOSTS[region]).replace(/\/$/, "");
  const capturesContent = resolveCaptureContent();
  for (const span of valid) {
    try {
      const response = await fetch(`${host}/api/ingest`, {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify(withRequiredFields(capturesContent ? span : stripSpanContent(span))),
        signal: AbortSignal.timeout(15_000),
      });
      if (response.ok) summary.sent++;
      else {
        summary.failed++;
        if (response.status === 401 || response.status === 403) throw new Error(`Uncoil rejected the API key (HTTP ${response.status}). Nothing more was sent.`);
        // Every rejected request counts toward pausing the key, so stop instead of sending the rest of the file.
        if (response.status === 429) throw new Error(`Uncoil is rate limiting this key (HTTP 429). Stopped after ${summary.sent} rows; wait a minute and run the import again.`);
      }
    } catch (error) {
      if (/^Uncoil (rejected|is rate limiting)/.test((error as Error).message)) throw error;
      summary.failed++;
    }
  }
  return summary;
}

export function formatImportSummary(s: ImportSummary): string {
  if (s.traces !== undefined) return s.dryRun ? `Dry run: ${s.rows} spans in ${s.traces} traces would be imported.` : `Imported ${s.sent} of ${s.rows} spans (${s.traces} traces)${s.failed ? `, ${s.failed} failed` : ""}.`;
  const head = s.dryRun ? `Dry run: ${s.rows - s.skipped} of ${s.rows} rows would be imported` : `Imported ${s.sent} of ${s.rows} rows`;
  return `${head}${s.skipped ? `, ${s.skipped} skipped (no request id or model)` : ""}${s.failed ? `, ${s.failed} failed` : ""}.`;
}
