import { api } from "convex/_generated/api";
import { getConvexClient } from "@/lib/convex";
import { hashApiKey } from "@/lib/api-keys";
import { fingerprintOfFailure, summarizeFailure } from "@/lib/run-failure";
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
    description: "Get one run: totals, first error, its failing steps and, when the same failure was fixed before, the saved fix note.",
    inputSchema: { type: "object", properties: { runId: { type: "string" } }, required: ["runId"] },
  },
  {
    name: "find_failed_runs",
    description: "Find runs that failed in the last 24 hours.",
    inputSchema: { type: "object", properties: { limit: { type: "number", minimum: 1, maximum: MAX_LIMIT } } },
  },
];

const clip = (value: unknown, rules: Rules) => redactString(String(value ?? ""), rules?.length ? rules : undefined).replace(/\s+/g, " ").slice(0, MAX_TEXT);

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

/** The newest fix note saved for this failure, as one line. A lookup problem never fails the run request. */
async function knownFixLine(request: Request, fingerprint: string, rules: Rules) {
  try {
    const notes = await getConvexClient().query(api.fixes.listByFingerprint, { apiKeyHash: hashApiKey(request.headers.get("authorization")!.slice(7).trim()), fingerprint });
    const latest = notes?.[0];
    return latest ? `known fix: this failed before and was fixed by: ${clip(latest.note, rules)}${latest.runId ? ` (run ${clip(latest.runId, rules)})` : ""}` : null;
  } catch { return null; }
}

async function callTool(request: Request, projectId: string, rules: Rules, name: string, args: Record<string, unknown>) {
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
      const spans = await getSpansForRun(runId, projectId);
      for (const span of spans.filter((span) => span.errorMessage || span.errorType).slice(0, 5)) lines.push(`failed step: ${span.toolName || span.modelId || span.spanType} | ${clip(span.errorType, rules)} | ${clip(span.errorMessage, rules)}`);
      const failure = summarizeFailure(spans, rules);
      if (failure) {
        lines.push(`first failure: step ${failure.stepIndex + 1} ${failure.stepName}${failure.parentChain.length ? ` (inside ${failure.parentChain.join(" > ")})` : ""}`);
        const fix = await knownFixLine(request, fingerprintOfFailure(failure), rules);
        if (fix) lines.push(fix);
      }
    }
    return lines.join("\n");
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
      if (!TOOLS.some((tool) => tool.name === name)) return rpcError(id, -32601, "Unknown tool. Available tools: list_runs, get_run, find_failed_runs");
      try {
        const output = await callTool(request, auth.projectId, auth.redactionRules, name, (message.params?.arguments ?? {}) as Record<string, unknown>);
        return output === null ? text(id, "Run not found.", true) : text(id, frameUntrusted(String(output)));
      } catch (error) {
        await reportHandledError("POST /api/mcp", error);
        return text(id, "Run data is temporarily unavailable. Try again in a moment.", true);
      }
    }
    default: return rpcError(id, -32601, "Method not found");
  }
}
