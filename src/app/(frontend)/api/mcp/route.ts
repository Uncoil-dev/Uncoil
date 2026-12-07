import { reportHandledError } from "@/lib/crash-report";
import { projectForApiKeyRequest } from "@/lib/api-key-auth";
import { frameUntrusted } from "@/lib/mcp-untrusted";
import { redactString } from "@/lib/redaction";
import { toRunSummary } from "@/lib/run-summary";
import { getRunSummary, getSpansForRun, listTraces } from "@/lib/tinybird";

export const runtime = "nodejs";

const protocolVersion = "2025-03-26";
const MAX_LIMIT = 20;
const MAX_TEXT = 300;
const MAX_PAYLOAD_BYTES = 8192;

type Rpc = { id?: unknown; method?: string; params?: Record<string, unknown> };
type Rules = string[] | undefined;

const rpc = (id: unknown, result: unknown) => Response.json({ jsonrpc: "2.0", id, result });
const rpcError = (id: unknown, code: number, message: string) => Response.json({ jsonrpc: "2.0", id, error: { code, message } });
const text = (id: unknown, value: string, isError = false) => rpc(id, { ...(isError ? { isError: true } : {}), content: [{ type: "text", text: value }] });

const TOOLS = [
  {
    name: "list_runs",
    description: "List recent agent runs for this project, newest first. One line per run.",
    inputSchema: { type: "object", properties: { status: { type: "string", enum: ["any", "failed", "succeeded"] }, limit: { type: "number", minimum: 1, maximum: MAX_LIMIT } } },
  },
  {
    name: "get_run",
    description: "Get one run: totals, first error and its failing steps.",
    inputSchema: { type: "object", properties: { runId: { type: "string" } }, required: ["runId"] },
  },
  {
    name: "find_failed_runs",
    description: "Find runs that failed in the last 24 hours.",
    inputSchema: { type: "object", properties: { limit: { type: "number", minimum: 1, maximum: MAX_LIMIT } } },
  },
  {
    name: "get_span",
    description: "Get one step of a run: its input and output (each trimmed to 8 KB), tool name, error, timings and the names of its parent steps.",
    inputSchema: { type: "object", properties: { runId: { type: "string" }, spanId: { type: "string" } }, required: ["runId", "spanId"] },
  },
];

const clip = (value: unknown, rules: Rules) => redactString(String(value ?? ""), rules?.length ? rules : undefined).replace(/\s+/g, " ").slice(0, MAX_TEXT);

/** Redacts first, then trims to a byte budget so a secret cut in half can never slip through. */
function payload(value: unknown, rules: Rules) {
  const full = redactString(String(value ?? ""), rules?.length ? rules : undefined);
  const bytes = Buffer.from(full, "utf8");
  if (bytes.length <= MAX_PAYLOAD_BYTES) return { text: full, truncated: false };
  return { text: bytes.subarray(0, MAX_PAYLOAD_BYTES).toString("utf8").replace(/\uFFFD+$/, ""), truncated: true };
}

function limitArg(value: unknown) {
  const parsed = Math.floor(Number(value));
  return Number.isFinite(parsed) ? Math.min(MAX_LIMIT, Math.max(1, parsed)) : 10;
}

function runLine(run: ReturnType<typeof toRunSummary>) {
  const error = run.firstError ? ` | error: ${run.firstError.replace(/\s+/g, " ").slice(0, MAX_TEXT)}` : "";
  return `${run.runId} | ${run.name.replace(/\s+/g, " ").slice(0, MAX_TEXT)} | ${run.status} | ${run.startedAt} | ${run.durationMs}ms | $${run.totalCostUsd.toFixed(4)}${error}`;
}

async function recentRuns(projectId: string, rules: Rules, status: "all" | "error" | "healthy", limit: number) {
  const toMs = Date.now();
  const { rows } = await listTraces(projectId, { fromMs: toMs - 86_400_000, toMs, status, sort: "startedAt", direction: "desc", pageSize: 20, page: 0 }, { extras: ["firstErrorMessage"] });
  const lines = rows.slice(0, limit).map((row) => runLine(toRunSummary(row, rules)));
  return lines.length ? lines.join("\n") : "No runs found in the last 24 hours.";
}

async function callTool(projectId: string, rules: Rules, name: string, args: Record<string, unknown>) {
  if (name === "list_runs") {
    const status = args.status === "failed" ? "error" : args.status === "succeeded" ? "healthy" : "all";
    return recentRuns(projectId, rules, status, limitArg(args.limit));
  }
  if (name === "find_failed_runs") return recentRuns(projectId, rules, "error", limitArg(args.limit));
  if (name === "get_run") {
    const runId = String(args.runId ?? "");
    if (!runId || runId.length > 200) return null;
    const row = await getRunSummary(projectId, runId, { extras: ["firstErrorMessage"] });
    if (!row) return null;
    const lines = [runLine(toRunSummary(row, rules)), `steps: ${Number(row.spanCount)}, errors: ${Number(row.errorCount)}`];
    if (Number(row.errorCount) > 0) {
      const failed = (await getSpansForRun(runId, projectId)).filter((span) => span.errorMessage || span.errorType).slice(0, 5);
      for (const span of failed) lines.push(`failed step: ${span.toolName || span.modelId || span.spanType} | ${clip(span.errorType, rules)} | ${clip(span.errorMessage, rules)}`);
    }
    return lines.join("\n");
  }
  if (name === "get_span") {
    const runId = String(args.runId ?? "");
    const spanId = String(args.spanId ?? "");
    if (!runId || runId.length > 200 || !spanId || spanId.length > 200) return null;
    const spans = await getSpansForRun(runId, projectId);
    const span = spans.find((item) => item.spanId === spanId);
    if (!span) return null;
    const byId = new Map(spans.map((item) => [item.spanId, item]));
    const parents: string[] = [];
    for (let id = span.parentSpanId, hops = 0; id && byId.has(id) && hops < 50; hops++) {
      const parent = byId.get(id)!;
      parents.unshift(clip(parent.toolName || parent.modelId || parent.spanType, rules));
      id = parent.parentSpanId;
    }
    const input = payload(span.input, rules);
    const output = payload(span.output, rules);
    return JSON.stringify({
      spanId: span.spanId,
      type: span.spanType,
      toolName: span.toolName || null,
      modelId: span.modelId || null,
      latencyMs: Number(span.latencyMs),
      createdAt: span.createdAt,
      parents,
      error: span.errorMessage || span.errorType ? { type: clip(span.errorType, rules), message: clip(span.errorMessage, rules) } : null,
      input: input.text,
      output: output.text,
      truncated: input.truncated || output.truncated,
    }, null, 2);
  }
  return undefined;
}

export async function GET() {
  return Response.json({ name: "Uncoil Trace MCP", transport: "streamable-http", endpoint: "/api/mcp", authentication: "Send the project API key as a Bearer token." });
}

/** Read-only MCP server over the key's own project runs, so a coding agent can look at its failed runs. */
export async function POST(request: Request) {
  const auth = await projectForApiKeyRequest(request);
  if ("error" in auth) return auth.error;

  const message = await request.json().catch(() => null) as Rpc | null;
  if (!message || typeof message !== "object") return rpcError(null, -32700, "Parse error");
  if (!message.method) return rpcError(message.id ?? null, -32600, "Invalid JSON-RPC request");
  const { id } = message;

  switch (message.method) {
    case "initialize": return rpc(id, { protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "uncoil-traces", version: "1.0.0" } });
    case "notifications/initialized": return new Response(null, { status: 204 });
    case "tools/list": return rpc(id, { tools: TOOLS });
    case "tools/call": {
      const name = String(message.params?.name ?? "");
      if (!TOOLS.some((tool) => tool.name === name)) return rpcError(id, -32601, "Unknown tool. Available tools: list_runs, get_run, find_failed_runs, get_span");
      try {
        const output = await callTool(auth.projectId, auth.redactionRules, name, (message.params?.arguments ?? {}) as Record<string, unknown>);
        return output === null ? text(id, name === "get_span" ? "Step not found." : "Run not found.", true) : text(id, frameUntrusted(String(output)));
      } catch (error) {
        await reportHandledError("POST /api/mcp", error);
        return text(id, "Run data is temporarily unavailable. Try again in a moment.", true);
      }
    }
    default: return rpcError(id, -32601, "Method not found");
  }
}
