/**
 * Reads a pasted agent log or trace and says where it failed, which steps were
 * slow and where tokens were wasted. Everything runs in the browser.
 *
 * Accepted input: a JSON trace (a list of steps or spans, OpenTelemetry export,
 * a chat message list with tool calls), JSON lines, a saved coding agent
 * session, or plain text logs with or without timestamps.
 */

import { sessionMessages } from "./agent-session.ts";
import { cleanLines, namesException, PY_HEAD, TS_RE } from "./log-lines.ts";
import { foldStacks, isStack, isStackPart, RUBY_ERROR, stackError, stackPlace } from "./log-stacks.ts";
import { completionMessages, copiedScreen, jsonFromPython, langChainMessages, prettyPrinted, saysItFailed } from "./pasted-chat.ts";
import { heuristicTokens } from "./tokens.ts";

export type StepKind = "llm" | "tool" | "retrieval" | "agent" | "other";

export type Step = {
  index: number;
  name: string;
  /** The whole name, when `name` is a cut version of it. */
  fullName?: string;
  kind: StepKind;
  status: "ok" | "error";
  /** The whole text, never cut: a cut can leave half a secret that masking no longer recognises. Shorten it where it is shown. */
  error?: string;
  /** True when a step inside this one failed too. */
  failedInside?: boolean;
  model?: string;
  startMs?: number;
  durationMs?: number;
  inputTokens?: number;
  outputTokens?: number;
  /** True when the token numbers were guessed from text length rather than read from the log. */
  tokensEstimated?: boolean;
  /** Short fingerprint of the input, used to spot identical repeated calls. */
  inputKey?: string;
  /** What went in and came out, as the log had it. Only read when the person chooses to keep the run. */
  input?: unknown;
  output?: unknown;
  /** Prompt tokens served from or written to a cache, which `inputTokens` leaves out. */
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
};

export type Severity = "problem" | "warning" | "tip";

export type Finding = {
  id: string;
  severity: Severity;
  title: string;
  detail: string;
  /** What to try next, in plain words. */
  fix?: string;
  stepIndexes?: number[];
};

export type Analysis = {
  format: "json-trace" | "json-lines" | "messages" | "text-log" | "empty";
  steps: Step[];
  totals: {
    steps: number;
    errors: number;
    wallMs?: number;
    inputTokens: number;
    outputTokens: number;
    tokensEstimated: boolean;
    wastedTokens: number;
    llmCalls: number;
    toolCalls: number;
  };
  firstFailure?: Step;
  findings: Finding[];
  notes: string[];
};

const MAX_STEPS = 5000;
/** An error says what it is at its start. Further on, a long tool result can mention anything. */
const ERROR_START = 400;
/** A program prints the same failure twice within this time. */
const RETRY_GAP_MS = 1000;
/** A failure that is printed over and over does not need every copy. */
const ENOUGH = 10_000;
const MAX_INPUT = 4_000_000;

// ---------------------------------------------------------------- helpers

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

function str(v: unknown): string | undefined {
  if (typeof v === "string") return v;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  return undefined;
}

function num(v: unknown): number | undefined {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  return undefined;
}

function get(obj: Obj, path: string): unknown {
  let cur: unknown = obj;
  for (const part of path.split(".")) {
    if (!isObj(cur)) return undefined;
    cur = cur[part];
  }
  return cur;
}

function first(obj: Obj, paths: string[]): unknown {
  for (const p of paths) {
    const v = obj[p] !== undefined ? obj[p] : p.includes(".") ? get(obj, p) : undefined;
    if (v !== undefined && v !== null && v !== "") return v;
  }
  return undefined;
}

/** Turns an OpenTelemetry attribute list into a flat object. */
function flattenAttributes(attrs: unknown): Obj {
  const out: Obj = {};
  if (Array.isArray(attrs)) {
    for (const a of attrs) {
      if (!isObj(a) || typeof a.key !== "string") continue;
      const v = a.value;
      if (isObj(v)) out[a.key] = v.stringValue ?? v.intValue ?? v.doubleValue ?? v.boolValue ?? undefined;
      else out[a.key] = v;
    }
  } else if (isObj(attrs)) {
    Object.assign(out, attrs);
  }
  return out;
}

function parseTime(v: unknown): number | undefined {
  if (v === undefined || v === null) return undefined;
  if (typeof v === "number") {
    if (v > 1e17) return v / 1e6; // nanoseconds
    if (v > 1e14) return v / 1e3; // microseconds
    if (v > 1e11) return v; // milliseconds
    if (v > 1e8) return v * 1000; // seconds
    return v; // relative milliseconds
  }
  if (typeof v === "string") {
    if (/^\d+$/.test(v.trim())) return parseTime(Number(v));
    const t = Date.parse(v);
    return Number.isNaN(t) ? undefined : t;
  }
  return undefined;
}

function fingerprint(v: unknown): string | undefined {
  if (v === undefined || v === null || v === "") return undefined;
  const text = typeof v === "string" ? v : safeStringify(v);
  return text.replace(/\s+/g, " ").trim();
}

function safeStringify(v: unknown): string {
  try {
    return JSON.stringify(v) ?? "";
  } catch {
    return "";
  }
}

function kindFrom(name: string, hint: string | undefined, hasModel: boolean, hasTokens: boolean): StepKind {
  const h = `${hint ?? ""} ${name}`.toLowerCase();
  if (/(retriev|vector|embed|search|rag\b|rerank)/.test(h)) return "retrieval";
  if (/(\bllm\b|chat|completion|generat|model|gpt|claude|gemini|llama|response)/.test(h) || hasModel || hasTokens) {
    if (/\btool\b|function_call|tool_call|tool\./.test(h) && !hasModel && !hasTokens) return "tool";
    return "llm";
  }
  if (/(\btool\b|function|action|invoke|call_|api|http|fetch|sql|shell|exec|browser)/.test(h)) return "tool";
  if (/(agent|chain|workflow|graph|run\b|pipeline|supervisor|planner)/.test(h)) return "agent";
  return "other";
}

// ------------------------------------------------------- JSON step reading

const LIST_KEYS = ["steps", "spans", "events", "observations", "runs", "child_runs", "trace", "traces", "records", "logs", "items", "data", "calls", "messages", "intermediate_steps"];

function findStepList(root: unknown, depth = 0): unknown[] | undefined {
  if (Array.isArray(root)) return root;
  if (!isObj(root) || depth > 4) return undefined;
  // OpenTelemetry export
  if (Array.isArray(root.resourceSpans)) {
    const spans: unknown[] = [];
    for (const rs of root.resourceSpans) {
      if (!isObj(rs)) continue;
      for (const key of ["scopeSpans", "instrumentationLibrarySpans"]) {
        const scopes = rs[key];
        if (!Array.isArray(scopes)) continue;
        for (const sc of scopes) if (isObj(sc) && Array.isArray(sc.spans)) spans.push(...sc.spans);
      }
    }
    return spans;
  }
  for (const key of LIST_KEYS) {
    const v = root[key];
    if (Array.isArray(v) && v.length > 0 && v.some(isObj)) return v;
    if (isObj(v)) {
      const inner = findStepList(v, depth + 1);
      if (inner && inner.length > 0) return inner;
    }
  }
  // A single step object.
  if (first(root, ["name", "tool", "span_name", "type", "role", "error", "errorMessage", "error_message", "exception.message", "level"]) !== undefined || errorFrom(root, {})) return [root];
  return undefined;
}

/** The object deeper in some JSON that holds an error, when nothing else in it looks like a step. */
function findError(root: unknown, depth = 0): Obj | undefined {
  if (typeof root !== "object" || root === null || depth > 6) return undefined;
  if (isObj(root) && (root.is_error === true || root.isError === true || first(root, ["error", "errorMessage", "error_message"])) && errorFrom(root, {})) return root;
  for (const value of Object.values(root)) {
    const found = findError(value, depth + 1);
    if (found) return found;
  }
  return undefined;
}

const CHILD_KEYS = ["child_runs", "children", "spans", "steps", "observations"];

/** Steps nested inside other steps, each one before the step it is part of, as they finished. */
function flattenSteps(list: unknown[]): Obj[] {
  const out: Obj[] = [];
  const visit = (o: Obj, depth: number) => {
    for (const key of depth < 50 ? CHILD_KEYS : []) if (Array.isArray(o[key])) for (const child of o[key].filter(isObj)) visit(child, depth + 1);
    out.push(o);
  };
  for (const o of list.filter(isObj)) visit(o, 0);
  return out;
}

const idOf = (o: Obj) => str(first(o, ["spanId", "span_id", "run_id", "id", "context.span_id"]));
const parentOf = (o: Obj) => str(first(o, ["parentSpanId", "parent_span_id", "parent_run_id", "parentObservationId", "parent_observation_id", "parent_id", "parentId"]));

/** A step that failed because a step inside it failed is marked, so the inner one is named as the failure. */
function readSteps(list: Obj[]): Step[] {
  const steps = list.map((o, i) => stepFromObject(o, i));
  const at = new Map(list.flatMap((o, i) => (idOf(o) ? [[idOf(o), i] as const] : [])));
  list.forEach((o, i) => {
    const parent = steps[at.get(parentOf(o)) ?? -1];
    if (steps[i].status === "error" && parent && parent !== steps[i]) parent.failedInside = true;
  });
  return steps;
}

const CHAT_ROLE = /^(?:user|assistant|system|developer|tool|function|human|ai|model)$/;

function isMessageList(list: unknown[]): boolean {
  const objs = list.filter(isObj);
  return objs.length > 0 && objs.filter((o) => CHAT_ROLE.test(str(o.role) ?? "")).length >= Math.ceil(objs.length * 0.8);
}

function errorFrom(o: Obj, attrs: Obj): string | undefined {
  const err = first(o, ["error", "exception", "error_message", "errorMessage", "err", "failure", "exception.message"]) ?? first(attrs, ["exception.message", "error.message", "error", "exception.type"]);
  if (err !== undefined && err !== false && err !== null) {
    if (isObj(err)) return str(err.message) ?? str(err.error) ?? str(err.type) ?? safeStringify(err);
    if (typeof err === "string") return [err, str(o.errorDescription)].filter(Boolean).join(": ");
    if (err === true) return "Marked as an error";
  }
  const statusRaw = first(o, ["status", "state", "outcome", "result_status", "level", "severity"]);
  const status = isObj(statusRaw) ? (str(statusRaw.code) ?? str(statusRaw.status)) : str(statusRaw);
  // Some Node loggers write the level as a number, where 50 is an error and 60 is fatal.
  const loud = (num(o.level) ?? 0) >= 50 && first(o, ["msg", "message", "fields.message"]) !== undefined;
  if (status && (loud || /^(error|failed|failure|fail|exception|fatal|critical|2|STATUS_CODE_ERROR|timeout|timed_out|cancelled|canceled)$/i.test(status))) {
    return str(first(o, ["message", "msg", "status_message", "statusMessage", "detail", "event", "fields.message"])) ?? (isObj(statusRaw) ? str(statusRaw.message) : undefined) ?? `Status: ${status}`;
  }
  // A warning in a log can still be the only line that says a call failed.
  const said = str(first(o, ["msg", "message"]));
  if (said && (num(o.level) === 40 || /^warn(?:ing)?$/i.test(str(o.level) ?? "")) && isErrorLine(said)) return said;
  const code = num(first(o, ["status_code", "statusCode", "http_status", "code"]));
  if (code !== undefined && code >= 400 && code < 600) return `HTTP ${code}${str(first(o, ["message", "reason"])) ? `: ${str(first(o, ["message", "reason"]))}` : ""}`;
  const exit = num(first(o, ["exit_code", "exitCode"]));
  if (exit !== undefined && exit !== 0) return str(first(o, ["stderr", "message", "output"])) ?? `Exit code ${exit}`;
  if (o.is_error === true || o.isError === true || (/^error$/i.test(str(o.type) ?? "") && str(o.message))) return textOf(o.content ?? o.message ?? o.result) || "Marked as an error";
  if (o.ok === false || o.success === false) return str(first(o, ["message", "reason"])) ?? "Reported as unsuccessful";
  return undefined;
}

function durationFrom(o: Obj, attrs: Obj, startMs: number | undefined, endMs: number | undefined): number | undefined {
  for (const key of ["duration_ms", "durationMs", "latency_ms", "latencyMs", "elapsed_ms", "elapsedMs", "time_ms", "ms"]) {
    const v = num(o[key] ?? attrs[key]);
    if (v !== undefined) return v;
  }
  for (const key of ["duration_s", "durationSeconds", "latency_s", "elapsed_s", "seconds", "elapsed", "elapsed_seconds"]) {
    const v = num(o[key] ?? attrs[key]);
    if (v !== undefined) return v * 1000;
  }
  const generic = num(o.duration ?? o.latency ?? attrs.duration);
  if (generic !== undefined) return generic; // documented: a bare "duration" is read as milliseconds
  if (startMs !== undefined && endMs !== undefined && endMs >= startMs) return endMs - startMs;
  return undefined;
}

function stepFromObject(o: Obj, index: number): Step {
  const attrs = flattenAttributes(o.attributes ?? o.metadata ?? o.extra);
  const usage = (isObj(o.usage) ? o.usage : isObj(o.token_usage) ? o.token_usage : isObj(o.usage_metadata) ? o.usage_metadata : isObj(attrs.usage) ? attrs.usage : {}) as Obj;
  const model = str(first(o, ["model", "model_name", "modelName", "llm.model", "gen_ai.request.model"]) ?? first(attrs, ["gen_ai.request.model", "llm.model_name", "model", "llm.model"]));
  const inTok = num(first(usage, ["prompt_tokens", "input_tokens", "inputTokens", "promptTokenCount", "prompt_token_count"]) ?? first(o, ["prompt_tokens", "input_tokens", "inputTokens", "tokens_in"]) ?? first(attrs, ["gen_ai.usage.input_tokens", "llm.token_count.prompt", "gen_ai.usage.prompt_tokens"]));
  const outTok = num(first(usage, ["completion_tokens", "output_tokens", "outputTokens", "candidatesTokenCount", "completion_token_count"]) ?? first(o, ["completion_tokens", "output_tokens", "outputTokens", "tokens_out"]) ?? first(attrs, ["gen_ai.usage.output_tokens", "llm.token_count.completion", "gen_ai.usage.completion_tokens"]));
  const totalTok = num(first(usage, ["total_tokens", "totalTokens", "totalTokenCount"]) ?? o.total_tokens ?? o.tokens ?? attrs["llm.token_count.total"]);
  const nameRaw = str(first(o, ["name", "span_name", "spanName", "tool", "tool_name", "toolName", "function", "operation", "operationName", "event", "action", "step", "type", "msg", "message", "n8nDetails.nodeName", "exception.type", "fields.message"])) ?? str(isObj(o.function) ? o.function.name : undefined) ?? (isObj(o.error) ? "API error" : "step");
  const name = nameRaw.slice(0, 120);
  const startMs = parseTime(first(o, ["startTimeUnixNano", "start_time", "startTime", "start", "started_at", "startedAt", "timestamp", "time", "ts", "created_at", "createdAt"]));
  const endMs = parseTime(first(o, ["endTimeUnixNano", "end_time", "endTime", "end", "ended_at", "endedAt", "finished_at"]));
  const durationMs = durationFrom(o, attrs, startMs, endMs);
  const hint = str(first(o, ["kind", "span_kind", "type", "run_type", "category", "observation_type"])) ?? str(attrs["openinference.span.kind"]) ?? str(attrs["gen_ai.operation.name"]);
  let inputTokens = inTok ?? (totalTok !== undefined && outTok !== undefined ? Math.max(0, totalTok - outTok) : undefined);
  let outputTokens = outTok ?? (totalTok !== undefined && inTok !== undefined ? Math.max(0, totalTok - inTok) : undefined);
  const kind = kindFrom(name, hint, !!model, inputTokens !== undefined || outputTokens !== undefined);
  const input = first(o, ["input", "inputs", "arguments", "args", "params", "parameters", "prompt", "query", "request"]);
  const output = first(o, ["output", "outputs", "result", "response", "content", "completion", "observation"]);
  let tokensEstimated = false;
  if (inputTokens === undefined && outputTokens === undefined && kind === "llm") {
    const inText = typeof input === "string" ? input : input ? safeStringify(input) : "";
    const outText = typeof output === "string" ? output : output ? safeStringify(output) : "";
    if (inText || outText) {
      inputTokens = inText ? heuristicTokens(inText) : undefined;
      outputTokens = outText ? heuristicTokens(outText) : undefined;
      tokensEstimated = true;
    }
  }
  const error = errorFrom(o, attrs);
  return {
    index,
    name,
    fullName: nameRaw === name ? undefined : nameRaw,
    kind,
    status: error ? "error" : "ok",
    error,
    model,
    startMs,
    durationMs,
    inputTokens,
    outputTokens,
    tokensEstimated,
    inputKey: fingerprint(input),
    input,
    output,
  };
}

/** The text of a message or tool result, whether it is a string or a list of blocks. */
function textOf(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) return content.map((c) => (isObj(c) ? str(c.text) : str(c)) ?? "").filter(Boolean).join(" ");
  return isObj(content) ? safeStringify(content) : "";
}

function stepsFromMessages(list: unknown[]): Step[] {
  const steps: Step[] = [];
  const pending = new Map<string, number>();
  let previousMs: number | undefined;
  let asked: string | undefined;
  const push = (s: Omit<Step, "index">) => steps.push({ ...s, index: steps.length });
  const call = (name: unknown, input: unknown, id: unknown, startMs: number | undefined) => {
    push({ name: str(name) ?? "tool call", kind: "tool", status: "ok", inputKey: fingerprint(input), input, startMs });
    if (str(id)) pending.set(String(id), steps.length - 1);
  };
  /** Puts a result on the call it answers. A result that says whether it failed is believed over its text. */
  const result = (id: unknown, name: unknown, text: string, failed: unknown, endMs: number | undefined) => {
    const error = (typeof failed === "boolean" ? failed : looksLikeErrorText(text)) ? text || "Tool reported an error" : undefined;
    let step = steps[pending.get(String(id)) ?? -1];
    if (!step) {
      push({ name: str(name) ?? "tool result", kind: "tool", status: "ok" });
      step = steps[steps.length - 1];
    }
    step.output = text;
    if (error) Object.assign(step, { status: "error", error });
    if (step.startMs !== undefined && endMs !== undefined && endMs >= step.startMs) step.durationMs = endMs - step.startMs;
  };

  for (const m of list) {
    if (!isObj(m)) continue;
    if (steps.length >= MAX_STEPS) break;
    const role = str(m.role) ?? "";
    const at = parseTime(m.timestamp);
    const content = textOf(m.content);
    const blocks = (Array.isArray(m.content) ? m.content : Array.isArray(m.parts) ? m.parts : []).filter(isObj);
    if (role === "assistant") {
      const calls = Array.isArray(m.tool_calls) ? m.tool_calls.filter(isObj) : [];
      if (m.callsOnly !== true) {
        const usage = isObj(m.usage) ? m.usage : undefined;
        const error = str(m.failure) ?? (m.failed === true ? content || "The model call failed" : undefined);
        const durationMs = at !== undefined && previousMs !== undefined && at >= previousMs ? at - previousMs : undefined;
        push({
          name: str(m.name) ?? "assistant reply", kind: "llm", status: error ? "error" : "ok", error, model: str(m.model), startMs: durationMs === undefined ? at : previousMs, durationMs,
          inputTokens: num(usage?.prompt_tokens ?? usage?.input_tokens), outputTokens: num(usage?.completion_tokens ?? usage?.output_tokens) ?? heuristicTokens(content + safeStringify(calls)), tokensEstimated: !usage,
          cacheReadTokens: num(usage?.cache_read_input_tokens), cacheWriteTokens: num(usage?.cache_creation_input_tokens), input: asked, output: content,
        });
        asked = undefined;
      }
      for (const c of calls) {
        const fn = isObj(c.function) ? c.function : c;
        call(fn.name, fn.arguments ?? fn.input, c.id, at);
      }
    }
    if (role === "user" && content) asked = content;
    if (role === "tool" || role === "function") {
      if (!blocks.some((b) => b.type === "tool-result")) result(m.tool_call_id, m.name, content, m.is_error, at);
    }
    for (const b of blocks) {
      const type = str(b.type) ?? "";
      if (type === "tool_use") call(b.name, b.input, b.id, at);
      else if (type === "tool_result") result(b.tool_use_id, undefined, textOf(b.content), b.is_error, at);
      else if (type === "tool-call") call(b.toolName, b.input ?? b.args, b.toolCallId, at);
      else if (type === "tool-result") {
        const output = isObj(b.output) ? b.output : undefined;
        const failed = b.isError === true || /^error/.test(str(output?.type) ?? "");
        result(b.toolCallId, b.toolName, textOf(output?.value ?? b.result), failed || undefined, at);
      } else if (type.startsWith("tool-") || type === "dynamic-tool") {
        call(b.toolName ?? type.slice(5), b.input, b.toolCallId, at);
        if (b.state === "output-error") result(b.toolCallId, undefined, str(b.errorText) ?? "", true, undefined);
      }
    }
    previousMs = at ?? previousMs;
  }
  return steps;
}

const FAILED_JSON = /["']error["']\s*:(?!\s*(?:null|none|false|""|''|0\b))|["'](?:success|ok)["']\s*:\s*false|["']errors["']\s*:\s*\[\s*\{\s*["']message["']|["']is_?error["']\s*:\s*true/i;
/** A status of the answer itself. Deeper down it can belong to a payment or an order that was looked up. */
const FAILED_STATUS = /^(?:\[\w+\])?[^{[]*\{[^{[]*["']status["']\s*:\s*["'](?:error|failed|failure)["']/i;

function looksLikeErrorText(text: string): boolean {
  const start = text.slice(0, ERROR_START).trim();
  if (/^(error|exception|traceback|failed|fatal)\b/i.test(start) || FAILED_JSON.test(start) || FAILED_STATUS.test(start)) return true;
  if (/^[{[]/.test(start)) {
    const whole = tryJson(text);
    if (whole.ok && isObj(whole.value) && /^(?:error|failed|failure)$/i.test(str(whole.value.status) ?? "")) return true;
    return saysItFailed(start.match(/^\{[^{[]*["'](?:message|detail|msg|result|reason)["']\s*:\s*["']([^"']*)/)?.[1] ?? "");
  }
  return saysItFailed(start) || namesException(start.split("\n", 1)[0].replace("(", ":"));
}

// ------------------------------------------------------------ text logs

function parseLineTime(raw: string): number | undefined {
  const t = raw.replace(",", ".");
  if (/^\d{2}:/.test(t)) {
    const [h, m, s] = t.split(":");
    return (Number(h) * 3600 + Number(m) * 60 + Number(s)) * 1000;
  }
  const iso = t.replace(" ", "T");
  const ms = Date.parse(/(Z|[+-]\d{2}:?\d{2})$/.test(iso) ? iso : `${iso}Z`);
  return Number.isNaN(ms) ? undefined : ms;
}

const ERROR_LINE = /❌|\bERR!|\bpanicked at\b|\b(?:out of memory|segmentation fault|SIG(?:SEGV|ABRT|KILL|BUS|ILL)|ECONN(?:REFUSED|RESET|ABORTED)|ETIMEDOUT|ENOTFOUND|EADDRINUSE|EACCES|EPERM|ENOENT|ENOSPC)\b|\b[Ee]xit(?:ed with)? (?:code|status):? [1-9]\d*\b|\bis_?error["']?\s*[:=]\s*true\b|\b(error(?!\()|panic|crashed|exception|traceback|fatal|failed|failure|timed? ?out|timeout|refused|denied|unauthorized|forbidden|rate.?limit|invalid|exceeded|overloaded)\b/i;
/** Text about errors that is not one: a heading, a web page, a command with its filter, a warning from Python itself. */
const NOT_LOG = /^[\w ]{0,20}\btraceback\b[\w ]{0,20}:?$|^\{?\s*"(?:role|content|text|description|prompt)"\s*:|^(?!Traceback)\S.{0,300}:\d+: \w+Warning: |^\*\*[^*]+\*\*:?$|^#{1,6}\s+\S|^<\/?[a-z!][^>]*>|^(?:\$|❯|PS [A-Z]:\\[^>]*>) \S|\|\s*(?:grep|tail|head|jq)\s|^echo ["']|^File ".+", line \d+/i;
/** A bare 500 can be a row count, so the number has to be named as a status. */
const ERROR_STATUS = /"HTTP\/[\d.]+ 4\d\d\b|\b(?:HTTP(?:\/[\d.]+)?|status(?:[_ ]?code)?|code|error|response|returned|got)\W{1,4}(?:4(?!04)\d\d|50[0234]|529)\b(?!\s+(?:rows?|results?|items?|records?|docs|documents?|tokens?|ms|chars|characters|bytes|lines?|messages?|chunks?)\b)|\brate.?limit\W{1,3}429\b|\b(?:429 Too Many|50[0234] (?:Internal|Bad Gateway|Service|Gateway))/i;
const NOT_ERROR_LINE = /\b(0 errors|no errors?|error[s]? (?:count|rate)\s*[:=]\s*0|retry(?:ing)? (?:succeeded|ok)|recovered)\b|\berror["']?\s*[:=]\s*(?:null|none|false|""|'')/i;
const CALM_LINE = /^(?:time=\S+\s+)?level=["']?(?:info|INFO|debug|DEBUG)\b|^\W{0,3}(?:[\w.]+\W{1,3})?(?:INFO|Info|DEBUG)\b|^\[(?:info|debug)\s*\]/;
/** On a calm line a lone word "error" can be a state or a topic. */
const CALM_ERROR = /\b(?:errored|failed|failure|exception|traceback|timed? ?out|refused|denied|unauthorized|forbidden|overloaded|exceeded)\b|\bfatal:|["'][\w.]*(?:Error|Exception): |\berror["']?\s*[:=]/i;
/** What an agent thinks or plans can speak of an earlier failure. */
const THOUGHT = /^(?:INFO\s+)?(?:\[[\w.]+\]\s*)?[^\w\s]{0,4}\s*(?:Thought|Thinking|Reasoning|Eval|Memory|Next goal)\s*:(?!\s*fail)/iu;
/** A limit that was set, not one that was reached, or words that say nothing failed. The rest of the line can still say that something did. */
const SETTING = /\bno (?:exceptions?|failures?)\b|\bwithout (?:an? |any )?(?:errors?|exceptions?|failures?)\b|\b(?:failed|failures?|errors?|exceptions?)["']?\s*[:=]\s*0\b(?!\.)|\b0 (?:failed|failures?|exceptions?)\b|\b\w{0,40}(?:timeout|limit)(?!\w{0,40}(?:error|exception|exceeded))\w{0,40}\s*[=:]\s*[\d.]+\s*(?!exceeded|reached)\w*/gi;
/** Text about what happens when something fails. */
const TOPIC = /\b(?:error|exception)s?[ _-]handl\w+|\bof an (?:error|exception)\b|\ban (?:error|exception) (?:that|in the|thrown by)\b/gi;
const ERROR_START_WORD = /^\s*(?:error|exception|traceback|failed)\b/i;

/** An exception printed with its arguments or details in place of a colon. */
const ERROR_CLASS = /^(?:\w+\.)*[A-Z]\w*[a-z](?:Error|Exception)\s*[("'|]/;

function isErrorLine(body: string): boolean {
  if (/^(ERROR|CRITICAL|FATAL)\b/.test(body) || namesException(body) || ERROR_CLASS.test(body) || RUBY_ERROR.test(body)) return true;
  if (NOT_ERROR_LINE.test(body) || NOT_LOG.test(body) || THOUGHT.test(body)) return false;
  // "timeout=30s" is a setting, and a calm line may quote words like "failed" from the agent's own answer.
  const said = body.replace(SETTING, "").replace(TOPIC, "");
  if (CALM_LINE.test(body)) return FAILED_STATUS.test(body) || CALM_ERROR.test(said.replace(/"([^"]*)"(\s*:)?/g, (quote, words, key) => (key || ERROR_START_WORD.test(words) || saysItFailed(words) ? quote : ""))) || ERROR_STATUS.test(body);
  return ERROR_LINE.test(said) || ERROR_STATUS.test(body);
}

const NO_ERROR = /\berror["']?\s*[:=]\s*(?:null|none|false|""|'')/gi;

/** Whether a step that did not count as failed still speaks of a failure, so the person is told to look at it. */
function mentionsFailure(s: Step): boolean {
  const said = (typeof s.output === "string" ? s.output : s.output === undefined ? "" : safeStringify(s.output)).slice(0, ERROR_START).replace(SETTING, "").replace(NO_ERROR, "");
  return !NOT_ERROR_LINE.test(said) && !NOT_LOG.test(said) && (ERROR_LINE.test(said) || ERROR_STATUS.test(said) || /\bnot found\b|[\s:=](?:40\d|42\d|50[0234])\s*$|\b(?:could ?n(?:o|['’])t|unable to|can ?not|does not exist|at capacity|disconnected)\b|失败|失敗/i.test(said));
}

/** An HTTP client writes this line when the answer is in. */
const REQUEST_DONE = /\b(?:GET|POST|PUT|PATCH|DELETE) https?:\/\/\S+.{0,20}\bHTTP\/[\d.]+ \d{3}\b/;
const MODEL_REQUEST = /\bPOST https?:\/\/([^\s"/]+)\S{0,200}(?:\/(?:completions|responses|messages|converse(?:-stream)?)|generateContent)\b.{0,20}\bHTTP\/[\d.]+ \d{3}\b/i;
const TOOL_CALL = /\btool[_ ]call\b(?! (?:failed|returned|finished|result|error))|\b(?:calling|using|invoking|running|executing) tool\b/i;
const TOOL_DONE = /\btool[_ ](?:result|response|output)\b|\btool\b.{1,80}\b(?:failed|returned|finished|completed|succeeded|errored|timed out|result|response|error)\b/i;

/** The tool, model and step name a log line speaks of. Also run on the masked line, so a kept run cannot take a name from what was hidden. */
export function namesInLine(entry: string): { tool: RegExpMatchArray | null; model?: string; name: string; kind?: string } {
  const body = entry.split("\n", 1)[0];
  // LangChain writes the path to the step: [llm/error] [1:chain:agent > 2:llm:ChatOpenAI].
  const path = body.match(/\[(?:llm|chain|tool|agent|retriever)\/\w+\] \[(?:[^\]]* > )?\d+:(\w+):([^\]]+)\]/);
  if (path) return { tool: null, model: undefined, name: path[2], kind: path[1] };
  const result = body.match(/\bname=['"]([\w.-]+)['"][^)]{0,400}\bis_error=True/)?.[1];
  if (result) return { tool: null, model: undefined, name: result, kind: "tool" };
  const tool = body.match(/\b(?:tool(?:[_ ]call|_(?:result|response|output))?|calling tool|invok(?:ed?|ing)|using tool|action|function(?:[_ ]call)?)\b["']?\s*[:=]?\s*[`'"]?(?!(?:calls?|calling|specification|execution|permission|choice|result|input|name|messages?|results?|returned|failed|errors?|is|was|use|with|for|must)\b)([A-Za-z_][\w.-]{1,60})/i);
  const place = !tool && isStack(entry) ? stackPlace(entry) : undefined;
  if (place) return { tool: null, model: undefined, name: place };
  const thrown = isStack(entry) && PY_HEAD.test(body) ? stackError(entry)?.match(/^[\w.]+/)?.[0] : undefined;
  if (thrown) return { tool: null, model: undefined, name: thrown };
  const host = body.match(MODEL_REQUEST)?.[1];
  if (host) return { tool: null, model: undefined, name: host, kind: "llm" };
  const model = body.match(/\b(gpt-[\w.-]+|claude-[\w.-]+|gemini-[\w.-]+|llama-?[\w.-]*|mistral-[\w.-]+|o[34](?:-mini)?)\b/i)?.[1];
  const name = tool ? tool[1].replace(/[.-]+$/, "") : model ?? body.replace(/^\[?(?:INFO|DEBUG|WARN(?:ING)?|ERROR|TRACE|CRITICAL|FATAL)\b\]?\s*[-:|]?\s*/i, "").slice(0, 60);
  return { tool, model, name };
}

const MARKED_ERROR = /^\[?(?:ERROR|error|ERR)\]?[\s:|-]*/;

/** What a program says while all is well. */
const PROGRESS = /(?<!\bnot |n't |never )\b(?:start(?:ed|ing)|launch(?:ed|ing)|connect(?:ed|ing)|initiali[sz](?:ed|ing)|load(?:ed|ing)|install(?:ed|ing)|listening|running|ready|finished|completed?|done|succeeded|success(?:ful|fully)?|ok)\b/i;

/**
 * Some programs print every line as an error, because it came over the error stream. Then the word says nothing.
 * Without a line on progress, as in the output of a search for the word, it does.
 */
function allMarkedError(lines: string[]): boolean {
  const said = lines.map((l) => l.replace(TS_RE, "").trim()).filter(Boolean);
  if (said.length < 5 || said.filter((l) => MARKED_ERROR.test(l)).length < said.length * 0.9) return false;
  return said.some((l) => PROGRESS.test(l));
}

/** Whether two failures in a row are one, because the second repeats what the first said. */
function sameError(one: string, two: string): boolean {
  const reason = (text: string) => text.split("\n", 1)[0].slice(0, ERROR_START).replace(TS_RE, "").replace(/^.*\b\w*(?:Error|Exception|ERROR|failed|error)\b\S*\s*[:-]\s*/, "").trim();
  const [a, b] = [reason(one), reason(two)];
  return (a.length >= 20 && two.includes(a)) || (b.length >= 20 && one.includes(b));
}

/** The call a result belongs to. Calls made side by side are answered in the order they were made. */
function openCall(steps: Step[], calls: Set<Step>, name: string): Step | undefined {
  const isOpen = (s: Step | undefined) => s?.name === name && calls.has(s);
  let at = steps.findLastIndex(isOpen);
  while (at > 0 && isOpen(steps[at - 1])) at--;
  return steps[at];
}

function stepsFromText(text: string): Step[] {
  const steps: Step[] = [];
  const calls = new Set<Step>();
  /** When a step ended, for steps whose log says so. */
  const ends = new Map<Step, number | undefined>();
  const lines = cleanLines(text);
  const shouts = allMarkedError(lines);
  const isFailed = (body: string) => isErrorLine(shouts ? body.replace(MARKED_ERROR, "") : body);
  const failed = (entry: string) => isFailed(entry.replace(TS_RE, "").trim());
  for (const entry of foldStacks(lines, failed)) {
    const tsMatch = entry.match(TS_RE);
    const startMs = tsMatch ? parseLineTime(tsMatch[1]) : undefined;
    const body = (tsMatch ? entry.slice(tsMatch[0].length) : entry).trim();
    if (!body) continue;
    const crash = isStack(body) ? stackError(body) ?? body : undefined;
    const isError = crash !== undefined || isFailed(body.split("\n", 1)[0]) || isFailed(body);
    // What a tool gave back in an agent's printed thoughts belongs to the action above it.
    const action = /^Observation:/.test(body) ? steps.findLast((s) => s.kind === "tool") : undefined;
    if (action && isError) {
      Object.assign(action, { status: "error", error: crash ?? body, output: `${action.output}\n${body}` });
      continue;
    }
    // Programs log an error and print it again right after. Some time later it is a new try that failed the same way.
    const before = steps[steps.length - 1];
    const later = startMs !== undefined && before?.startMs !== undefined && startMs - before.startMs >= RETRY_GAP_MS;
    if (isError && !later && before?.status === "error" && sameError(`${before.error}\n${before.output}`.slice(0, 2_000), crash ?? body)) {
      if (textOf(before.output).length < ENOUGH) before.output = `${before.output}\n${body}`;
      continue;
    }
    const { tool: toolMatch, model, name, kind } = namesInLine(body);
    // The line that says how a tool call ended belongs to the line that started it.
    const open = toolMatch && !TOOL_CALL.test(body) && TOOL_DONE.test(body.split("\n", 1)[0]) ? openCall(steps, calls, name) : undefined;
    if (open && calls.delete(open)) {
      open.output = `${open.output}\n${body}`;
      if (isError) Object.assign(open, { status: "error", error: crash ?? body });
      if (startMs !== undefined && open.startMs !== undefined && startMs >= open.startMs) open.durationMs = startMs - open.startMs;
      ends.set(open, startMs);
      continue;
    }
    const tokenMatch = body.match(/(\d[\d,]*)\s*(?:prompt|input)\s*tokens?[^\d]{0,40}(\d[\d,]*)\s*(?:completion|output)\s*tokens?/i) ?? body.match(/(?:prompt|input)[_ ]tokens?\s*[:=]\s*(\d[\d,]*)[^\d]{1,20}(?:completion|output)[_ ]tokens?\s*[:=]\s*(\d[\d,]*)/i);
    const durMatch = body.match(/\b(?:took|in|duration|elapsed|latency)[:=\s]+(\d+(?:\.\d+)?)\s*(ms|s|sec|seconds|milliseconds)\b/i);
    steps.push({
      index: steps.length,
      name,
      kind: kind ? kindFrom("", kind, false, false) : toolMatch ? "tool" : model || tokenMatch ? "llm" : "other",
      status: isError ? "error" : "ok",
      error: isError ? crash ?? body : undefined,
      model,
      startMs,
      durationMs: durMatch ? Number(durMatch[1]) * (/^m/i.test(durMatch[2]) ? 1 : 1000) : undefined,
      inputTokens: tokenMatch ? Number(tokenMatch[1].replace(/,/g, "")) : undefined,
      outputTokens: tokenMatch ? Number(tokenMatch[2].replace(/,/g, "")) : undefined,
      inputKey: toolMatch ? body.slice(toolMatch.index! + toolMatch[0].length).trim() || undefined : undefined,
      output: body,
    });
    const step = steps[steps.length - 1];
    if (toolMatch && TOOL_CALL.test(body)) calls.add(step);
    if (REQUEST_DONE.test(body) && startMs !== undefined && before) {
      // The request ran from the line above until this one.
      const from = ends.get(before) ?? before.startMs;
      if (from !== undefined && startMs >= from) Object.assign(step, { startMs: from, durationMs: startMs - from });
      ends.set(step, startMs);
      if (!ends.has(before)) ends.set(before, before.startMs);
    }
    if (steps.length >= MAX_STEPS) break;
  }
  // When lines carry timestamps, a line lasts until the next one starts.
  for (let i = 0; i < steps.length - 1; i++) {
    const a = steps[i];
    const b = steps[i + 1];
    if (!ends.has(a) && a.durationMs === undefined && a.startMs !== undefined && b.startMs !== undefined && b.startMs >= a.startMs) a.durationMs = b.startMs - a.startMs;
  }
  return steps;
}

// ---------------------------------------------------------------- analysis

export type ErrorClass = { id: string; label: string; fix: string };

const ERROR_CLASSES: Array<ErrorClass & { test: RegExp }> = [
  { id: "cut", label: "The reply hit its output limit", test: /finish_reason: length/, fix: "Raise the maximum output tokens for this call, or ask for a shorter reply. A tool call that was cut off has broken arguments." },
  { id: "steps", label: "The agent hit its step limit before it finished", test: /recursion.?limit|GraphRecursionError|(?<![\w])max(?:imum)?[_ ]?(?:number of )?(?:turns|iterations|steps)|MaxTurnsExceeded|exceeded \d+ [\w -]*(?:round ?trips|turns|steps)/i, fix: "Look at the last few steps first: the agent is often repeating a call that keeps failing. Fix that call or give the agent a clear way to stop, and raise the limit only if the work really needs more steps." },
  { id: "quota", label: "The account is out of credit", test: /insufficient_quota|402 payment required|usage limit reached|billing[_ ]exhausted|exceeded your current quota|credit balance is too low/i, fix: "Add credit or raise the spending limit on your provider's billing page. Waiting and retrying will not help." },
  { id: "memory", label: "The machine ran out of memory", test: /out[ -]of[ -](?:device[ -]?)?memory|OutOf(?:Device)?Memory|\bOOM\b/i, fix: "Use a smaller model, a shorter context or fewer requests at once, or run it on a machine with more memory." },
  { id: "history", label: "The message history has a tool call without its result", test: /must be followed by tool messages|no tool output found|without a corresponding .{0,40}result|tool_use.{0,60}without.{0,20}tool_result|unexpected.{0,20}tool_use_id/i, fix: "Add one tool result for every tool call before the next model call, also when the tool failed. Check that trimming the history does not cut between the two." },
  { id: "context", label: "The prompt was too long for the model", test: /context[_ ]length|max_seq_len|maximum context|too many tokens|token limit|prompt is too long|input is too long|string too long|input tokens exceed|(?:payload|request)(?: entity)? too large|exceeds? the (?:model'?s )?(?:context|limit)/i, fix: "Trim the history, summarise older turns or retrieve fewer chunks. Check how large the prompt grew just before this step." },
  { id: "tool-missing", label: "The agent called a tool that does not exist", test: /unknown tool|unavailable tool|NoSuchTool|tool ["'`]?[^\s"'`]+["'`]?[^\w.]{0,6}(?:was |is )?not (?:found|available)|no such tool|tool reference \S+ not found|unknown function|function .* not found|not a valid tool/i, fix: "Make tool names exact and unique, and list only the tools that are really available on this call." },
  { id: "install", label: "A package is missing or does not match", test: /ModuleNotFoundError|No module named|Cannot find (?:module|package)|cannot import name|DLL load failed|PackageNotFoundError|(?:is |are )?not installed|unmet prerequisites|version [`'"]\S+ not found|dlopen\(|NoClassDefFound|ClassNotFound|unknown model architecture|got an unexpected keyword argument|executable not found|OUTDATED_LOCKFILE|failed to build `|please install|ERR_MODULE_NOT_FOUND|ERR_PACKAGE_PATH_NOT_EXPORTED|MissingMethodException|command not found/i, fix: "Install the package in the environment the agent runs in. If it is there, two packages expect different versions of it: update them together." },
  { id: "file-access", label: "The computer refused access to a file or program", test: /EACCES|EPERM|Errno 13|permission denied(?: @|:? ["'(]?[~/\\.])|operation not permitted/i, fix: "Check who owns the file named in the error and that the agent runs as a user who may open it. In a container, check how the folder is mounted." },
  { id: "schema", label: "The model output or tool input was not valid", test: /JSONDecodeError|Json(?:Parse|Mapping)?Exception|ValidationError|ZodError|InvalidDataException|un(?:supported|known) parameter|expecting value: line|badly formed|cannot be (?:an )?empty|(?<!\barg \d )must (?:have|be an?) [a-z]|invalid \w+ (?:id|uuid)\b|value_error|expecting property name|invalid (?:message format|byte sequence)|extra inputs are not permitted|cannot be converted to type|unsupported (?!operand)[\w ]*(?:format|type)\b|\bexpected:? \w+, (?:but )?received|\bexpected [`"'].{1,12} at line \d|must be (?:less|greater|at (?:least|most))\b|"?code\\?"?: \\?"invalid_(?:type|value)|(?:failed to|could not|cannot) (?:parse|deserialize)|error in code parsing|invalid (?:arguments|schema) for|missing \d+ required|validation errors? (?:for|detected)/i, fix: "Tighten the tool definition, add an example and return the exact validation error to the model so it can correct itself once." },
  { id: "rate", label: "A rate limit was hit", test: /\b429\b|rate.?limit|too many requests|quota|insufficient_quota|tokens per min|requests per min/i, fix: "Slow down or queue calls, retry with growing waits, and compare your usage with the limits on your provider dashboard." },
  { id: "timeout", label: "A call timed out", test: /timed? ?out|timeout|deadline exceeded|ETIMEDOUT|took too long|took over \d|not finished after/i, fix: "Raise the timeout only if the work is really slow. Otherwise shorten the prompt, cut the output length or split the step." },
  { id: "auth", label: "Credentials were rejected", test: /(?<![.\d])40[13]\b(?!\.\d)|unauthori[sz]ed|forbidden|invalid api key|authentication_failed|could not load credentials|no (?:\w+ ){0,2}credentials?\b|(?:unable to|could not) (?:find|load) (?:\w+ )?credentials|invalid_?(?:bearer|jwt| jwt)|not authorized|api key is (?:disabled|expired|invalid)|api_key .{0,30}must be set|incorrect api key|permission denied|authentication/i, fix: "Check the API key in this environment, its project and whether it may use this model or tool." },
  { id: "connection", label: "A connection failed", test: /connection attempts? failed|connection prematurely closed|premature close|closed the connection|transport error|transport is not ready|ERR_SSL|(?:host|server) is offline|no close frame|ConnectException|ConnectError\b|ClosedChannel|Connection(?:Closed)?Error\b|ClosedResource|error sending http|server has gone away|connection (?:refused|closed|error|reset|broken|dropped|lost|aborted)|could not connect|(?:stream|server) disconnected|stopped arriving|session terminated|ECONNREFUSED|\bENOTFOUND|EAI_AGAIN|getaddrinfo|failed to fetch(?! \w)|fetch failed/i, fix: "Check that the service or MCP server is running and that this address and port can be reached from where the agent runs." },
  { id: "overloaded", label: "The provider was overloaded or down", test: /\b50[0234]\b|overloaded|at capacity|server[_ ](?:is )?busy|service unavailable|bad gateway|internal server error|temporarily unavailable|ECONNRESET|ECONNREFUSED|\bENOTFOUND|socket hang up|network/i, fix: "Retry with a short wait and add a fallback model. Check the provider status page for an incident." },
  { id: "schema", label: "The model output or tool input was not valid", test: /(?<!\.)\bjson(?!rpc)|schema|validation|\bpars(?:e|ing)\b|malformed|unexpected token|missing (?:required )?(?:field|argument|parameter)|invalid (?:argument|parameter|input|tool|value)/i, fix: "Tighten the tool definition, add an example and return the exact validation error to the model so it can correct itself once." },
  { id: "filter", label: "A safety filter blocked the reply", test: /content[_ ]filter|content policy|safety|blocked|(?<!["'])refus(?:ed|al)|cannot assist/i, fix: "Look at the prompt and the retrieved text that triggered it. Rephrase, or handle the refusal as its own outcome." },
  { id: "not-found", label: "Something the agent looked for was missing", test: /(?<!method )not found|\b404\b|no such file|FileNotFound|cannot find the (?:path|file)|does not exist|NotExists?(?:Error|Exception)?\b|\w_missing\b|ENOENT/i, fix: "Check the id, path or URL the agent used, and make tools say clearly when a lookup has no result." },
];

export function classifyError(text: string | undefined): ErrorClass | undefined {
  // These say the code itself is wrong, whatever word its names or values happen to hold.
  if (!text || /^(?:[\w.]+\.)?(?:AttributeError|NameError|KeyError|IndexError|AssertionError|UnboundLocalError|ZeroDivisionError|ReferenceError|NotImplementedError|NullPointerException|NullReferenceException|\w*SerializationError)\b/.test(text)) return undefined;
  // A line number such as 503, or a file called schema.py, says nothing about the error.
  const said = text.replace(/File "[^"\n]*", line \d+(?:, in \S+)?|\bline \d+(?=, in\b)/g, "");
  const hit = ERROR_CLASSES.find((c) => c.test.test(said));
  return hit ? { id: hit.id, label: hit.label, fix: hit.fix } : undefined;
}

/** The advice for a failed step. What led to an error says more than the error that was thrown because of it. */
export function adviceFor(error: string | undefined): ErrorClass | undefined {
  const at = error ? Math.max(...["(cause: ", "(caused by ", "(first error: "].map((mark) => error.lastIndexOf(mark))) : -1;
  return (at >= 0 ? classifyError(error?.slice(error.indexOf(" ", at + 7) + 1).slice(0, ERROR_START)) : undefined) ?? classifyError(error?.slice(0, ERROR_START));
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

export function formatMs(ms: number | undefined): string {
  if (ms === undefined || !Number.isFinite(ms)) return "—";
  if (ms < 1) return "<1 ms";
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(ms < 10_000 ? 2 : 1)} s`;
  const totalSeconds = Math.round(ms / 1000);
  return `${Math.floor(totalSeconds / 60)} min ${totalSeconds % 60} s`;
}

const SAYS_WHY_WITHIN = 40;
/** A failure without a reason: "Status: Failed", or a request that came back with an error code. */
const isBare = (s: Step) => /^\W*(?:\S+:\d+:\s*)?(?:[\w ]{0,20}:\s*)?\W*(?:[\w-]+ ){0,3}(?:failed|failure|error|errored)\W*$|^\W*(?:[\w.]+\W{1,3})?INFO\b.*\bHTTP\/\d|^\W*HTTP(?:\/[\d.]+)? \d{3}[\w ]*\W*$/i.test(s.error?.slice(0, ERROR_START) ?? "");

/** A failure the log itself only warns about. */
const isWarning = (s: Step) => /^\W*(?:[\w.]+\W{1,3})?WARN(?:ING)?\b/i.test(typeof s.output === "string" ? s.output : "");

function stepLabel(s: Step) {
  return `step ${s.index + 1} (${s.name})`;
}

export function analyzeLog(raw: string): Analysis {
  const empty: Analysis = {
    format: "empty",
    steps: [],
    totals: { steps: 0, errors: 0, inputTokens: 0, outputTokens: 0, tokensEstimated: false, wastedTokens: 0, llmCalls: 0, toolCalls: 0 },
    findings: [],
    notes: [],
  };
  const notes: string[] = [];
  let text = raw ?? "";
  if (!text.trim()) return empty;
  if (text.length > MAX_INPUT) {
    text = text.slice(0, MAX_INPUT);
    // The last line is cut in half, so it is left out.
    if (text.includes("\n")) text = text.slice(0, text.lastIndexOf("\n"));
    notes.push("The paste was very large, so only the first 4 MB was read.");
  }

  let format: Analysis["format"] = "text-log";
  let steps: Step[] = [];
  const trimmed = text.trim().replace(/^```[a-z]*\n?/i, "").replace(/\n?```$/, "");

  const asJson = tryJson(trimmed);
  const parsed = asJson.ok ? asJson : tryJson(jsonFromPython(trimmed));
  if (parsed.ok) {
    const list = findStepList(parsed.value);
    const messages = completionMessages(parsed.value) ?? (list && (sessionMessages(list) ?? langChainMessages(list) ?? (isMessageList(list) ? list : undefined)));
    if (messages) {
      format = "messages";
      steps = stepsFromMessages(messages);
    } else if (list) {
      format = "json-trace";
      const root = parsed.value;
      // The step that holds the list can be the one that failed.
      const flat = flattenSteps(isObj(root) && errorFrom(root, {}) && CHILD_KEYS.some((key) => root[key] === list) ? [root] : list);
      steps = readSteps(flat.slice(0, MAX_STEPS));
      if (flat.length > MAX_STEPS) notes.push(`Only the first ${MAX_STEPS} steps were read.`);
    }
    if (steps.length === 0) {
      const found = findError(parsed.value);
      if (found) {
        format = "json-trace";
        steps = readSteps([found]);
      }
    }
  } else {
    // The command that printed the lines is often copied with them.
    const lines = trimmed.split(/\r?\n/).filter((l) => l.trim() && !/^[$❯] \S/.test(l));
    const objs = lines.flatMap((line) => {
      const v = tryJson(line.trim());
      return v.ok && isObj(v.value) ? [v.value] : [];
    });
    // A copied or shortened file often has a cut line at either end, so a few unreadable lines are skipped.
    const unread = lines.length - objs.length;
    const allJson = lines.length > 1 && objs.length > 0 && unread <= Math.max(objs.length > 2 ? 2 : 0, Math.floor(lines.length * 0.05));
    if (allJson && unread > 0) notes.push(`${unread} line${unread === 1 ? " was" : "s were"} cut off or not JSON, and skipped.`);
    const messages = allJson ? sessionMessages(objs) ?? langChainMessages(objs) ?? (isMessageList(objs) ? objs : undefined) : undefined;
    if (messages) {
      format = "messages";
      steps = stepsFromMessages(messages);
    } else if (allJson) {
      format = "json-lines";
      steps = readSteps(flattenSteps(objs).slice(0, MAX_STEPS));
    }
  }
  if (steps.length === 0) {
    if (parsed.ok) {
      return { ...empty, notes: [...notes, "This is valid JSON, but it does not look like a trace. Paste a list of steps or spans, or a chat message list with tool calls."] };
    }
    const pretty = prettyPrinted(trimmed);
    const chat = pretty?.messages ?? copiedScreen(trimmed);
    steps = chat ? [...stepsFromMessages(chat), ...(pretty?.rest ? stepsFromText(pretty.rest) : [])] : stepsFromText(trimmed);
    format = chat ? "messages" : "text-log";
    const only = steps[0];
    if (steps.length === 1 && only.kind === "other" && only.status === "ok" && only.startMs === undefined) steps = [];
  }
  if (steps.length === 0) return { ...empty, notes: [...notes, isStackPart(trimmed) ? "This is the middle of a crash, and the line that names the error is not in it. Copy the lines below it too." : "Nothing in this paste looked like a step or a log line."] };

  steps = steps.map((s, i) => ({ ...s, index: i }));

  // Makes relative start times start at zero for display and for wall time.
  const starts = steps.map((s) => s.startMs).filter((v): v is number => v !== undefined);
  const ends = steps.map((s) => (s.startMs !== undefined && s.durationMs !== undefined ? s.startMs + s.durationMs : s.startMs)).filter((v): v is number => v !== undefined);
  const wallMs = starts.length > 0 && ends.length > 0 ? Math.max(...ends) - Math.min(...starts) : undefined;

  const errors = steps.filter((s) => s.status === "error");
  const findings: Finding[] = [];
  const inner = errors.filter((s) => !s.failedInside);
  // A log often prints that something failed a few lines before it says why.
  const says = format === "text-log" && inner[0] && isBare(inner[0]) ? inner.find((s) => !isBare(s) && s.index - inner[0].index <= SAYS_WHY_WITHIN) : undefined;
  // A warning about something else can come before the error that stopped the run.
  const passed = format === "text-log" && inner[0] && isWarning(inner[0]) ? inner.find((s) => !isWarning(s) && !isBare(s) && !CALM_LINE.test(textOf(s.output))) : undefined;
  const firstFailure = passed ?? says ?? inner[0] ?? errors[0];

  // ---- failures
  if (firstFailure) {
    const cls = adviceFor(firstFailure.error);
    const after = steps.length - firstFailure.index - 1;
    findings.push({
      id: "first-failure",
      severity: "problem",
      title: `First failure at ${stepLabel(firstFailure)}`,
      detail: `${cls ? cls.label + ". " : ""}${firstFailure.error ? `The log says: “${firstFailure.error.slice(0, 220)}”. ` : ""}${after > 0 ? `${after} more step${after === 1 ? "" : "s"} ran after it.` : "It was the last step."}`,
      fix: cls?.fix ?? "Open this step and check its input and the exact error message. Return clear errors from tools so the agent can recover.",
      stepIndexes: [firstFailure.index],
    });
    const groups = new Map<string, Step[]>();
    for (const e of errors.filter((s) => s !== firstFailure)) {
      const key = adviceFor(e.error)?.id ?? "other";
      groups.set(key, [...(groups.get(key) ?? []), e]);
    }
    for (const [key, list] of groups) {
      const cls = ERROR_CLASSES.find((c) => c.id === key);
      findings.push({
        id: `more-errors-${key}`,
        severity: "warning",
        title: `${list.length} more failed step${list.length === 1 ? "" : "s"}${cls ? `: ${cls.label.toLowerCase()}` : ""}`,
        detail: list.slice(0, 4).map((s) => stepLabel(s)).join(", ") + (list.length > 4 ? ` and ${list.length - 4} more` : "") + ".",
        fix: cls?.fix,
        stepIndexes: list.map((s) => s.index),
      });
    }
  }

  // ---- an answer given although a tool failed
  const last = steps[steps.length - 1];
  const unsolved = last && last.status === "ok" && (format === "messages" ? last.kind === "llm" && textOf(last.output).trim() : format === "text-log" && /\bfinal[_ ](?:answer|output|response)\b/i.test(textOf(last.output)))
    ? errors.findLast((s) => s.kind === "tool" && !steps.some((t) => t.index > s.index && t.kind === "tool" && t.status === "ok")) : undefined;
  if (unsolved) {
    findings.push({
      id: "answer-after-failure",
      severity: "warning",
      title: `The agent still answered after ${stepLabel(unsolved)} failed`,
      detail: `No tool call worked after that failure. The run ends with: “${textOf(last.output).trim().slice(0, 220)}”.`,
      fix: "Check that the answer does not claim something that never happened. Give the error back to the model and tell it to say so when an action did not go through.",
      stepIndexes: [unsolved.index, last.index],
    });
  }

  // ---- slow steps
  const timed = steps.filter((s) => s.durationMs !== undefined && s.durationMs > 0);
  const totalTimed = timed.reduce((a, s) => a + (s.durationMs ?? 0), 0);
  if (timed.length >= 3 && totalTimed > 0) {
    const med = median(timed.map((s) => s.durationMs ?? 0));
    const slow = [...timed]
      .filter((s) => (s.durationMs ?? 0) >= med * 2 && (s.durationMs ?? 0) / totalTimed >= 0.15)
      .sort((a, b) => (b.durationMs ?? 0) - (a.durationMs ?? 0))
      .slice(0, 3);
    for (const s of slow) {
      const share = Math.round(((s.durationMs ?? 0) / totalTimed) * 100);
      findings.push({
        id: `slow-${s.index}`,
        severity: share >= 40 ? "warning" : "tip",
        title: `Slow: ${stepLabel(s)} took ${formatMs(s.durationMs)}`,
        detail: `That is about ${share}% of all timed work and ${Math.round((s.durationMs ?? 0) / Math.max(med, 1))}× the typical step.`,
        fix: s.kind === "llm" ? "Shorten the prompt, cap the output length, use a smaller model for this step, or stream the answer." : s.kind === "tool" ? "Check what this tool waits on. Run independent tool calls in parallel and cache repeated lookups." : "Look at what this step waits on, and whether it can run alongside other steps.",
        stepIndexes: [s.index],
      });
    }
  } else if (timed.length === 0) {
    notes.push("No timings were found, so slow steps could not be checked. Add start and end times or a duration to each step.");
  }

  // ---- repeated identical calls
  const seen = new Map<string, Step[]>();
  for (const s of steps) {
    if (s.kind === "other" || !s.inputKey) continue;
    const key = `${s.kind}|${s.name}|${s.inputKey}`;
    seen.set(key, [...(seen.get(key) ?? []), s]);
  }
  let wastedTokens = 0;
  const wastedSteps = new Set<number>();
  for (const [, list] of seen) {
    if (list.length < 2) continue;
    const dup = list.slice(1);
    const wasted = dup.reduce((a, s) => a + (s.inputTokens ?? 0) + (s.outputTokens ?? 0), 0);
    dup.forEach((s) => wastedSteps.add(s.index));
    wastedTokens += wasted;
    findings.push({
      id: `repeat-${list[0].index}`,
      severity: list.length >= 3 ? "warning" : "tip",
      title: `${list[0].name} was called ${list.length} times with the same input`,
      detail: `Steps ${list.map((s) => s.index + 1).slice(0, 8).join(", ")}${list.length > 8 ? "…" : ""}. ${wasted > 0 ? `The repeats used about ${wasted.toLocaleString("en-US")} tokens.` : "Repeats cost time and money and usually mean the agent is stuck."}`,
      fix: "Cache the result inside the run, tell the agent what it already tried, and stop after two identical calls.",
      stepIndexes: list.map((s) => s.index),
    });
  }

  // ---- retries after errors and tokens spent on failed steps
  for (const e of errors) {
    if (wastedSteps.has(e.index)) continue;
    const spent = (e.inputTokens ?? 0) + (e.outputTokens ?? 0);
    if (spent > 0) {
      wastedTokens += spent;
      wastedSteps.add(e.index);
    }
  }
  const retryRuns: Step[][] = [];
  for (let i = 1; i < steps.length; i++) {
    if (steps[i - 1].status === "error" && steps[i].name === steps[i - 1].name && steps[i].kind !== "other") {
      const last = retryRuns[retryRuns.length - 1];
      if (last && last[last.length - 1].index === i - 1) last.push(steps[i]);
      else retryRuns.push([steps[i - 1], steps[i]]);
    }
  }
  for (const run of retryRuns) {
    if (run.length >= 3) {
      findings.push({
        id: `retry-${run[0].index}`,
        severity: "warning",
        title: `${stepLabel(run[0])} was retried ${run.length - 1} times`,
        detail: "Several attempts in a row at the same step. Each retry spends time, and for model calls, tokens.",
        fix: "Cap retries at two or three, wait longer between them, and change something (a shorter prompt, another model) rather than repeating the same call.",
        stepIndexes: run.map((s) => s.index),
      });
    }
  }

  // ---- loop of the same steps
  const loop = detectLoop(steps, format);
  if (loop) {
    findings.push({
      id: "loop",
      severity: "warning",
      title: `The agent looped: “${loop.pattern.join(" → ")}” ran ${loop.times} times in a row`,
      detail: `From step ${loop.start + 1} to step ${loop.end + 1}. Loops are the most common reason one run costs far more than the rest.`,
      fix: "Set a hard cap on steps, detect that the last results did not change and stop, and give the agent a clear way to say it is done or stuck.",
      stepIndexes: Array.from({ length: loop.end - loop.start + 1 }, (_, i) => loop.start + i),
    });
  }

  // ---- context growth
  const llm = steps.filter((s) => s.kind === "llm" && s.inputTokens !== undefined);
  if (llm.length >= 3) {
    const firstIn = llm[0].inputTokens ?? 0;
    const lastIn = llm[llm.length - 1].inputTokens ?? 0;
    if (firstIn > 0 && lastIn >= firstIn * 2 && lastIn - firstIn >= 1000) {
      const total = llm.reduce((a, s) => a + (s.inputTokens ?? 0), 0);
      findings.push({
        id: "context-growth",
        severity: "warning",
        title: `The prompt grew from ${firstIn.toLocaleString("en-US")} to ${lastIn.toLocaleString("en-US")} tokens`,
        detail: `Every model call re-sends the whole history, so input added up to ${total.toLocaleString("en-US")} tokens across ${llm.length} calls.`,
        fix: "Summarise older turns, drop tool output the agent no longer needs, and keep the start of the prompt identical so a prompt cache can reuse it.",
        stepIndexes: [llm[0].index, llm[llm.length - 1].index],
      });
    }
  }

  // ---- very large single outputs
  const hungry = [...steps].filter((s) => (s.outputTokens ?? 0) >= 4000).sort((a, b) => (b.outputTokens ?? 0) - (a.outputTokens ?? 0)).slice(0, 2);
  for (const s of hungry) {
    findings.push({
      id: `big-output-${s.index}`,
      severity: "tip",
      title: `${stepLabel(s)} wrote ${(s.outputTokens ?? 0).toLocaleString("en-US")} tokens`,
      detail: "Output tokens cost several times more than input tokens.",
      fix: "Ask for a shorter format, set a maximum output length, or have tools return only the fields the agent needs.",
      stepIndexes: [s.index],
    });
  }

  const inputTokens = steps.reduce((a, s) => a + (s.inputTokens ?? 0), 0);
  const outputTokens = steps.reduce((a, s) => a + (s.outputTokens ?? 0), 0);
  const tokensEstimated = steps.some((s) => s.tokensEstimated && (s.inputTokens !== undefined || s.outputTokens !== undefined));
  if (inputTokens + outputTokens === 0) notes.push("No token counts were found, so token waste could not be measured. Log prompt and completion tokens on each model call.");
  const cachedTokens = steps.reduce((sum, s) => sum + (s.cacheReadTokens ?? 0) + (s.cacheWriteTokens ?? 0), 0);
  if (cachedTokens > 0) notes.push(`The log also counts ${cachedTokens.toLocaleString("en-US")} cached prompt tokens, which have their own prices and are not in the totals above.`);
  if (tokensEstimated) notes.push("Some token numbers were estimated from text length because the log did not include them.");

  if (errors.length === 0 && format !== "text-log" && /"is_?error"\s*:\s*true/i.test(text)) {
    findings.push({
      id: "unplaced-error",
      severity: "warning",
      title: "This log marks an error we could not place at a step",
      detail: "Something inside it is flagged as an error, in a shape this checker does not read yet.",
      fix: "Search the log for “error” and paste the part around it.",
    });
  }
  const mention = errors.length === 0 && !findings.some((f) => f.id === "unplaced-error") ? steps.find((s) => (format !== "messages" || s.kind !== "llm") && mentionsFailure(s)) : undefined;
  if (mention) {
    findings.push({
      id: "mentioned-failure",
      severity: "warning",
      title: `No clear failure found, but ${stepLabel(mention)} mentions one`,
      detail: `The log says: “${String(typeof mention.output === "string" ? mention.output : safeStringify(mention.output)).slice(0, 220)}”.`,
      fix: "Read this step. If it did fail, let the tool return a clear error, so the agent and this checker can see it.",
      stepIndexes: [mention.index],
    });
  }
  if (findings.length === 0) {
    findings.push({
      id: "clean",
      severity: "tip",
      title: "No failures, loops or wasted calls found",
      detail: `${steps.length} step${steps.length === 1 ? "" : "s"} were read and nothing stood out.`,
    });
  }
  const order: Record<Severity, number> = { problem: 0, warning: 1, tip: 2 };
  findings.sort((a, b) => order[a.severity] - order[b.severity]);

  return {
    format,
    steps,
    totals: {
      steps: steps.length,
      errors: errors.length,
      wallMs,
      inputTokens,
      outputTokens,
      tokensEstimated,
      wastedTokens,
      llmCalls: steps.filter((s) => s.kind === "llm").length,
      toolCalls: steps.filter((s) => s.kind === "tool").length,
    },
    firstFailure,
    findings,
    notes,
  };
}

function tryJson(text: string): { ok: true; value: unknown } | { ok: false } {
  const t = text.trim();
  if (!t || (t[0] !== "{" && t[0] !== "[")) return { ok: false };
  try {
    return { ok: true, value: JSON.parse(t) };
  } catch {
    return { ok: false };
  }
}

/** Finds a short pattern of steps repeated at least three times back to back. */
function detectLoop(steps: Step[], format: Analysis["format"]): { pattern: string[]; times: number; start: number; end: number } | undefined {
  const names = steps.map((s) => s.name);
  // An agent that calls the same tools on new inputs is getting on with its work. A text log's input also holds timings, so there only the names count.
  const again = (a: Step, b: Step) => a.name === b.name && (format === "text-log" || a.kind === "llm" || !a.inputKey || !b.inputKey || a.inputKey === b.inputKey);
  let best: { pattern: string[]; times: number; start: number; end: number } | undefined;
  for (let size = 1; size <= 4; size++) {
    for (let start = 0; start + size * 3 <= names.length; start++) {
      let times = 1;
      while (start + (times + 1) * size <= names.length && steps.slice(start, start + size).every((s, k) => again(s, steps[start + times * size + k]))) times++;
      const first = start;
      // A start later in the same stretch can only find a shorter one.
      start += (times - 1) * size - (times > 1 ? 1 : 0);
      if (times >= 3) {
        const unique = new Set(names.slice(first, first + size));
        if (size > 1 && unique.size === 1) continue; // covered by the size 1 case
        // Several replies in a row are a conversation.
        if (format === "messages" && steps.slice(first, first + size).every((s) => s.kind === "llm")) continue;
        const covered = times * size;
        if (!best || covered > best.times * best.pattern.length) best = { pattern: names.slice(first, first + size), times, start: first, end: first + covered - 1 };
      }
    }
  }
  // A plain alternation like search → read → search → read is normal for two repeats, so we ask for three.
  return best;
}
