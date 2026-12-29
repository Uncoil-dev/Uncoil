import { api } from "convex/_generated/api";
import { getConvexClient } from "@/lib/convex";
import { hashApiKey } from "@/lib/api-keys";
import { fingerprintOfFailure, summarizeFailure } from "@/lib/run-failure";
import { reportHandledError } from "@/lib/crash-report";
import { projectForApiKeyRequest } from "@/lib/api-key-auth";
import { frameUntrusted } from "@/lib/mcp-untrusted";
import { redactString } from "@/lib/redaction";
import { toRunSummary } from "@/lib/run-summary";
import { fixCheckFor } from "@/lib/fix-check";
import { MAX_RUN_TO_GRADE_BYTES, runToGrade, tryReportWrongAnswer } from "@/lib/judge-run";
import { listSteps, oneRowPerStep } from "@/lib/run-steps";
import { isFailed } from "@/lib/trace-diff";
import { getRunSummary, getSpansForRun, getStepsForRun, listTraces } from "@/lib/tinybird";

export const runtime = "nodejs";

const protocolVersion = "2025-03-26";
const MAX_LIMIT = 20;
const MAX_DAYS = 30;
const MAX_TEXT = 300;
const MAX_PAYLOAD_BYTES = 8192;
const MAX_BODY_BYTES = 16_384;
const MAX_OUTPUT_BYTES = 20_480;

type Rpc = { id?: unknown; method?: string; params?: Record<string, unknown> };
type Rules = string[] | undefined;

const rpc = (id: unknown, result: unknown) => Response.json({ jsonrpc: "2.0", id, result });
const rpcError = (id: unknown, code: number, message: string) => Response.json({ jsonrpc: "2.0", id, error: { code, message } });
const text = (id: unknown, value: string, isError = false) => rpc(id, { ...(isError ? { isError: true } : {}), content: [{ type: "text", text: value }] });

/** The key alone decides which project is graded, so the caller has to say which one it means. */
const PROJECT_ID = { type: "string", description: "The id of the project the person asked you to grade, from the grading prompt they copied. If you were not given one, ask them. Never guess it." };
const WRONG_PROJECT = "This connection belongs to another Uncoil project, so nothing was read or saved. Stop and tell the person. To connect the right project, they follow step 1 under Settings > AI and model keys in that project.";
const NO_PROJECT = "projectId is missing. Ask the person for the grading prompt under Settings > AI and model keys in their project. It names the project to grade.";

const TOOLS = [
  {
    name: "list_runs",
    description: "List recent agent runs for this project, newest first. One line per run with its outcome: running, failed, recovered (a step failed and the run got past it) or succeeded. status failed lists runs that ended failed, succeeded lists runs where no step failed, and any also shows recovered and running ones. Looks back 1 day unless you give days.",
    inputSchema: { type: "object", properties: { status: { type: "string", enum: ["any", "failed", "succeeded"] }, limit: { type: "number", minimum: 1, maximum: MAX_LIMIT }, days: { type: "number", minimum: 1, maximum: MAX_DAYS } } },
  },
  {
    name: "get_run",
    description: "Get one run: totals, first error, its failing steps, the saved fix note when the same failure was fixed before, and its steps in start order with FAILED on the ones that failed. Each step has the id that get_span needs to read its input and output. A long run shows its failures and the steps around them; fromStep reads on from a step number.",
    inputSchema: { type: "object", properties: { runId: { type: "string" }, fromStep: { type: "integer", minimum: 1, description: "Step number to list from, for a run too long to show at once" } }, required: ["runId"] },
  },
  {
    name: "find_failed_runs",
    description: "Find runs that ended failed in the last 24 hours. Runs that hit an error and recovered, or are still running, are not listed; list_runs shows them.",
    inputSchema: { type: "object", properties: { limit: { type: "number", minimum: 1, maximum: MAX_LIMIT } } },
  },
  {
    name: "get_span",
    description: "Get one step of a run, by the id that get_run lists for it: its input and output (each trimmed to 8 KB), tool name, error with its stack trace when the SDK sent one, timings and the names of its parent steps.",
    inputSchema: { type: "object", properties: { runId: { type: "string" }, spanId: { type: "string" } }, required: ["runId", "spanId"] },
  },
  {
    name: "check_fix",
    description: "Check whether a fix worked: compares how many runs failed the same way before and after the fix. Give a failed runId (the check starts at its newest saved fix note) or an error group id with since. Returns fixed, better, still_failing, too_early, no_baseline, came_back (failing again in the last day, or after a clean stretch since the fix, with returned true), weak_baseline (too little seen before the fix to judge), not_comparable, error_gone (no failure since, but the tool in emptyStep still comes back empty as it did in the runs that failed: read lastRunId with get_run and see whether it did what was asked) or recovered (it still happens, but a retry saved every run since), latestRunFailed (the newest run failed this way, whatever the status) and runsNeeded (more clean runs that would show it is fixed; null when it failed again or more runs cannot show it). failedElsewhere counts runs since that failed this way outside the compared setup. runningAfter counts runs since that hit the error and are still running; they are in no other count, so check again when they end. Only fixed means fixed: with too_early or weak_baseline, report the counts. Except for not_comparable, runsAfter 0 means the failing step has not run since.",
    inputSchema: { type: "object", properties: { runId: { type: "string" }, group: { type: "string" }, since: { type: "string", description: "2h, 7d, a date, or a release name" } } },
  },
  {
    name: "list_ai_checks",
    description: "List this project's AI checks with the rubric for each. Grade runs yourself with these rubrics (read each run with read_run_to_grade, or with get_run and get_span for a check that is about single steps), then save each grade with save_ai_check_grade. Grades you save run on your own model plan and never use the project's AI check limit.",
    inputSchema: { type: "object", properties: { projectId: PROJECT_ID }, required: ["projectId"] },
  },
  {
    name: "read_run_to_grade",
    description: "Read one finished run in a single call, for a check that grades the whole run: input (what the person asked, sometimes empty), output (the final answer), conversation (what the model was given, with the question) and steps (each tool with what went in and came back, long texts shortened). error is there when the final step recorded one, and earlierStepsLeftOut says how many older steps are missing. Emails, phone numbers, keys and birth dates such as 1990-02-03 are masked. get_run and get_span show timings and fuller step texts.",
    inputSchema: { type: "object", properties: { runId: { type: "string" } }, required: ["runId"] },
  },
  {
    name: "save_ai_check_grade",
    description: "Save your grade for one AI check on one run (or one step of it). Leave spanId out to grade the whole run. score is 0 to 1 by the check's rubric; explanation is one or two plain sentences on why. A step already graded at this check version keeps its first grade.",
    inputSchema: { type: "object", properties: { projectId: PROJECT_ID, checkId: { type: "string" }, runId: { type: "string" }, spanId: { type: "string" }, score: { type: "number", minimum: 0, maximum: 1 }, explanation: { type: "string", maxLength: 2000 } }, required: ["projectId", "checkId", "runId", "score", "explanation"] },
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

/** Keeps a tool result under the output cap and says so when it cut something. */
function capOutput(value: string, max = MAX_OUTPUT_BYTES) {
  if (Buffer.byteLength(value) <= max) return value;
  return `${Buffer.from(value).subarray(0, max).toString("utf8").replace(/\uFFFD$/, "")}\n[truncated: output limited to ${max / 1024} KB]`;
}

function limitArg(value: unknown) {
  const parsed = Math.floor(Number(value));
  return Number.isFinite(parsed) ? Math.min(MAX_LIMIT, Math.max(1, parsed)) : 10;
}

function runLine(run: ReturnType<typeof toRunSummary>) {
  const error = run.firstError ? ` | error: ${run.firstError.replace(/\s+/g, " ").slice(0, MAX_TEXT)}` : "";
  return `${run.runId} | ${run.name.replace(/\s+/g, " ").slice(0, MAX_TEXT)} | ${run.outcome} | ${run.startedAt} | ${run.durationMs}ms | $${run.totalCostUsd.toFixed(4)}${error}`;
}

async function recentRuns(projectId: string, rules: Rules, status: "all" | "failed" | "healthy", limit: number, days = 1) {
  const toMs = Date.now();
  const { rows } = await listTraces(projectId, { fromMs: toMs - days * 86_400_000, toMs, ...(status === "failed" ? { status: "all", failedOnly: true } : { status }), sort: "startedAt", direction: "desc", pageSize: 20, page: 0 }, { extras: ["firstErrorMessage"] });
  const lines = rows.slice(0, limit).map((row) => runLine(toRunSummary(row, rules)));
  if (lines.length) return lines.join("\n");
  const window = days === 1 ? "24 hours" : `${days} days`;
  return status === "failed" ? `No run ended failed in the last ${window}. list_runs also shows runs that recovered or are still running.` : `No runs found in the last ${window}.`;
}

/** The newest fix note saved for this failure, as one line. A lookup problem never fails the run request. */
async function knownFixLine(request: Request, fingerprint: string, rules: Rules) {
  try {
    const notes = await getConvexClient().query(api.fixes.listByFingerprint, { apiKeyHash: hashApiKey(request.headers.get("authorization")!.slice(7).trim()), fingerprint });
    const latest = notes?.[0];
    return latest ? `known fix: this failed before and was fixed by: ${clip(latest.note, rules)}${latest.runId ? ` (run ${clip(latest.runId, rules)})` : ""}` : null;
  } catch { return null; }
}

/** When the newest fix note saved for this run's failure was created, or null. */
async function fixSavedAt(request: Request, projectId: string, runId: string, rules: Rules) {
  const failure = summarizeFailure(await getSpansForRun(runId, projectId), rules);
  if (!failure) return null;
  const notes = await getConvexClient().query(api.fixes.listByFingerprint, { apiKeyHash: hashApiKey(request.headers.get("authorization")!.slice(7).trim()), fingerprint: fingerprintOfFailure(failure) });
  return notes?.[0]?.createdAt ?? null;
}

const keyHash = (request: Request) => hashApiKey(request.headers.get("authorization")!.slice(7).trim());

async function callTool(request: Request, projectId: string, rules: Rules, name: string, args: Record<string, unknown>) {
  if (name === "list_ai_checks") {
    const checks = await getConvexClient().query(api.agentGrades.listChecks, { apiKeyHash: keyHash(request) });
    if (!checks?.length) return "This project has no AI checks yet. Add one under Evaluation in the Uncoil dashboard.";
    return JSON.stringify(checks, null, 2);
  }
  if (name === "read_run_to_grade") {
    const runId = String(args.runId ?? "").trim();
    if (!runId || runId.length > 200) return null;
    return (await runToGrade(projectId, runId)) ?? { error: "This run was not found, or it has not sent a final answer. If get_run shows it, read it with get_run and get_span instead." };
  }
  if (name === "save_ai_check_grade") {
    try {
      const saved = await getConvexClient().mutation(api.agentGrades.saveGrade, { apiKeyHash: keyHash(request), checkId: String(args.checkId), runId: String(args.runId), spanId: typeof args.spanId === "string" ? args.spanId : undefined, score: Number(args.score), explanation: String(args.explanation) });
      if (!saved) return { error: "This API key can only read. Use a full-access key to save grades." };
      if (saved.saved && saved.looksWrong) await tryReportWrongAnswer(projectId, String(args.runId).trim(), String(args.explanation));
      return saved.saved ? `Saved: ${saved.passed ? "passed" : "failed"}.` : "Already graded at this check version; kept the first grade.";
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      const known = ["Unknown AI check", "Run not found", "score must be", "explanation is required", "must be 1-200"].find((hint) => message.includes(hint));
      if (known) return { error: message.slice(message.indexOf(known)).split("\n")[0] };
      throw error;
    }
  }
  if (name === "list_runs") {
    const status = args.status === "failed" ? "failed" : args.status === "succeeded" ? "healthy" : "all";
    return recentRuns(projectId, rules, status, limitArg(args.limit), Math.min(MAX_DAYS, Math.max(1, Number(args.days) || 1)));
  }
  if (name === "find_failed_runs") return recentRuns(projectId, rules, "failed", limitArg(args.limit));
  if (name === "check_fix") {
    const runId = typeof args.runId === "string" ? args.runId.trim() : undefined;
    const group = typeof args.group === "string" ? args.group.trim() : undefined;
    const since = typeof args.since === "string" ? args.since.trim() : undefined;
    if ((!runId && !group) || [runId, group, since].some((value) => value && value.length > 200)) return { error: "Send runId (a failed run) or group (an error group id), and optionally since: 2h, 7d, a date, or a release name." };
    const result = await fixCheckFor(projectId, { runId, group, since }, (id) => fixSavedAt(request, projectId, id, rules));
    return "error" in result ? { error: result.error } : JSON.stringify(result.check, null, 2);
  }
  if (name === "get_run") {
    const runId = String(args.runId ?? "");
    if (!runId || runId.length > 200) return null;
    const row = await getRunSummary(projectId, runId, { extras: ["firstErrorMessage"] });
    if (!row) return null;
    const lines = [runLine(toRunSummary(row, rules)), `steps: ${Number(row.spanCount)}, errors: ${Number(row.errorCount)}`];
    const spans = oneRowPerStep(await getStepsForRun(runId, projectId));
    if (Number(row.errorCount) > 0) {
      for (const span of spans.filter(isFailed).slice(0, 5)) lines.push(`failed step: ${clip(span.toolName || span.modelId || span.spanType, rules)} | ${clip(span.errorType, rules)} | ${clip(span.errorMessage, rules)}`);
      const failure = summarizeFailure(spans, rules);
      if (failure) {
        lines.push(`failure to fix: step ${failure.stepIndex + 1} ${clip(failure.stepName, rules)}${failure.parentChain.length ? ` (inside ${clip(failure.parentChain.join(" > "), rules)})` : ""}`);
        const fix = await knownFixLine(request, fingerprintOfFailure(failure), rules);
        if (fix) lines.push(fix);
      }
    }
    const steps = listSteps(spans, { text: (value) => clip(value, rules), error: (value) => clip(value, rules) }, args.fromStep as number | undefined);
    if (steps) lines.push(steps);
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
      ...(span.stackTrace && { stackTrace: payload(span.stackTrace, rules).text }),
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

/** MCP server over the key's own project runs, so a coding agent can look at its failed runs and grade AI checks on its own plan. */
export async function POST(request: Request) {
  const auth = await projectForApiKeyRequest(request);
  if ("error" in auth) return auth.error;

  const declared = Number(request.headers.get("content-length") ?? 0);
  const raw = declared > MAX_BODY_BYTES ? null : await request.text().catch(() => null);
  if (raw === null || Buffer.byteLength(raw) > MAX_BODY_BYTES) return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32600, message: `Request body is limited to ${MAX_BODY_BYTES / 1024} KB` } }, { status: 413 });
  const message = (() => { try { return JSON.parse(raw) as Rpc | null; } catch { return null; } })();
  if (!message || typeof message !== "object") return rpcError(null, -32700, "Parse error");
  if (!message.method) return rpcError(message.id ?? null, -32600, "Invalid JSON-RPC request");
  const { id } = message;

  switch (message.method) {
    case "initialize": return rpc(id, { protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "uncoil-traces", version: "1.0.0" } });
    case "notifications/initialized": return new Response(null, { status: 204 });
    case "tools/list": return rpc(id, { tools: TOOLS });
    case "tools/call": {
      const name = String(message.params?.name ?? "");
      if (!TOOLS.some((tool) => tool.name === name)) return rpcError(id, -32601, `Unknown tool. Available tools: ${TOOLS.map((tool) => tool.name).join(", ")}`);
      try {
        const args = (message.params?.arguments ?? {}) as Record<string, unknown>;
        if (args.limit !== undefined && !Number.isFinite(Number(args.limit))) return rpcError(id, -32602, `limit must be a number between 1 and ${MAX_LIMIT}`);
        if (args.days !== undefined && !Number.isFinite(Number(args.days))) return rpcError(id, -32602, `days must be a number between 1 and ${MAX_DAYS}`);
        if ((name === "get_run" || name === "get_span" || name === "read_run_to_grade") && typeof args.runId !== "string") return rpcError(id, -32602, "runId must be a string");
        if (name === "get_run" && args.fromStep !== undefined && !(Number.isInteger(args.fromStep) && Number(args.fromStep) >= 1)) return rpcError(id, -32602, "fromStep must be a step number, 1 or higher");
        if (name === "get_span" && typeof args.spanId !== "string") return rpcError(id, -32602, "spanId must be a string");
        for (const key of ["runId", "group", "since"]) if (name === "check_fix" && args[key] !== undefined && typeof args[key] !== "string") return rpcError(id, -32602, `${key} must be a string`);
        if (name === "list_ai_checks" || name === "save_ai_check_grade") {
          if (typeof args.projectId !== "string" || !args.projectId.trim()) return text(id, NO_PROJECT, true);
          if (args.projectId.trim() !== auth.projectId) return text(id, WRONG_PROJECT, true);
        }
        if (name === "save_ai_check_grade") {
          if (["checkId", "runId", "explanation"].some((key) => typeof args[key] !== "string") || (args.spanId !== undefined && typeof args.spanId !== "string")) return rpcError(id, -32602, "checkId, runId and explanation must be strings");
          if (typeof args.score !== "number") return rpcError(id, -32602, "score must be a number from 0 to 1");
        }
        const output = await callTool(request, auth.projectId, auth.redactionRules, name, args);
        if (output && typeof output === "object") return text(id, output.error, true);
        return output === null ? text(id, name === "get_span" ? "Step not found." : "Run not found.", true) : text(id, frameUntrusted(capOutput(String(output), name === "read_run_to_grade" ? MAX_RUN_TO_GRADE_BYTES : undefined)));
      } catch (error) {
        await reportHandledError("POST /api/mcp", error);
        return text(id, "Run data is temporarily unavailable. Try again in a moment.", true);
      }
    }
    default: return rpcError(id, -32601, "Method not found");
  }
}
