import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { UNCOIL_REGION_HOSTS, type SpanData, type UncoilRegion } from "./index";

export type ImportFormat = "gateway-json" | "usage-csv";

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

/** Reads a gateway log export: a JSON array, an object with a `data` or `rows` array, JSON lines, or CSV with a header row. */
export function parseGatewayExport(text: string): Row[] {
  const trimmed = text.replace(/^﻿/, "").trim();
  if (!trimmed) return [];
  if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (Array.isArray(parsed)) return parsed as Row[];
      const inner = (parsed as Row).data ?? (parsed as Row).rows ?? (parsed as Row).requests;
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

const SESSION_KEYS = ["Session-Id", "session_id"];

/** Turns one exported row into an Uncoil span, or null when it has no request id. Custom properties become metadata; the session and user properties become sessionId and endUserId. */
export function mapGatewayRow(row: Row): SpanData | null {
  const id = text(pick(row, "request_id", "id"));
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

/** Reads an export file and sends each row to ingest as one run. With dryRun it only counts. Throws an Error with a plain message when the file or key is unusable. */
export async function runImport(file: string, options: ImportOptions = {}): Promise<ImportSummary> {
  let rows: Row[];
  try { rows = parseGatewayExport(readFileSync(file, "utf8")); }
  catch (error) { throw new Error(`Could not read ${file}: ${(error as Error).message}`); }
  const spans = options.format === "usage-csv" ? rows.map(mapUsageRow) : rows.map((row) => mapGatewayRow(row));
  const valid = spans.filter((span): span is SpanData => span !== null);
  const summary: ImportSummary = { rows: rows.length, sent: 0, failed: 0, skipped: spans.length - valid.length, dryRun: Boolean(options.dryRun) };
  if (options.dryRun) return summary;
  const apiKey = (options.apiKey || process.env.UNCOIL_API_KEY || "").trim();
  if (!apiKey) throw new Error("No API key was found. Set UNCOIL_API_KEY, run `npx @uncoil.dev/sdk login`, or pass --key. Use --dry-run to check the file without one.");
  const region = options.region ?? (/^uncoil_sk_live_us_/.test(apiKey) ? "us" : "eu");
  const host = (options.host || process.env.UNCOIL_HOST || UNCOIL_REGION_HOSTS[region]).replace(/\/$/, "");
  for (const span of valid) {
    try {
      const response = await fetch(`${host}/api/ingest`, {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify(withRequiredFields(span)),
        signal: AbortSignal.timeout(15_000),
      });
      if (response.ok) summary.sent++;
      else {
        summary.failed++;
        if (response.status === 401 || response.status === 403) throw new Error(`Uncoil rejected the API key (HTTP ${response.status}). Nothing more was sent.`);
      }
    } catch (error) {
      if ((error as Error).message.startsWith("Uncoil rejected")) throw error;
      summary.failed++;
    }
  }
  return summary;
}

export function formatImportSummary(s: ImportSummary): string {
  const head = s.dryRun ? `Dry run: ${s.rows - s.skipped} of ${s.rows} rows would be imported` : `Imported ${s.sent} of ${s.rows} rows`;
  return `${head}${s.skipped ? `, ${s.skipped} skipped (no request id or model)` : ""}${s.failed ? `, ${s.failed} failed` : ""}.`;
}
