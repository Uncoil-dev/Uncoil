import { createId } from "./id";
import { wasAborted } from './aborted';
import { ignoreRejection } from "./callback";
import { builtin } from "./builtin";
import { extractImages, hideImageData, IMAGE_NOTE, withoutImage, withoutImageData } from "./images";
import { causeStepId, nextMoment, thrownName, errorText, readableError } from "./cause";
import { addText, cutText, withRule, cutFirst, firstPart, isCutFirst, FIRST_CUT_CHARS } from "./cut";
import { contentOffForApp, mapToolArguments, maskFeedbackContent, resolveCaptureAllText, resolveCaptureContent, resolveCaptureImages, resolveEnabled, stripFeedbackContent, withErrorCode, stripSpanContent } from "./privacy";
import { lookLike } from "./look-like";
import { boundedJson, createBudget } from "./json";
import { regionOfHost } from "./region";
import { resolveRelease } from "./release";
import { MASKED_KEY_FIX, ODD_KEY_FIX, isMaskedKey, keyUnderAnotherName, loadUncoilEnv, whereEnvWasLookedFor } from "./env-file";
import { readEnv, workingDirectory } from "./env";
import { countStep, createStepLimit, StepLimitError, type StepLimit } from "./step-limit";
import { nodeModules, Spool } from "./spool";
import { currentChainId, openChainSteps } from "./integrations/langchain-context";
import { clock, msSince } from "./clock";
import { isFinalStatus, sendUnsentSpans, statusOf, unsentSpans, type UnsentSpan } from "./exit-send";
import { noteStart, notesAreOff, rememberRun } from "./recent-runs";
import * as signals from "./signals";
import { noteOpenSteps, setKeepContext, stepOpened } from "./unfinished";
import { redactNumericParts, SECRET_CONTEXT } from "./diagnostic-tokens";
import { isUnrecorded, unrecorded, unrecordedRequest } from "./unrecorded";
import { warn } from "./warn";
import { GuardStopError, SpendGuard, describeStop, resolveGuard, setCurrentAgent, type GuardPolicy, type GuardReceipt, type GuardStepResult } from "./guard";

export { StepLimitError };
export { GuardStopError, SAFE_GUARD, resetGuardSpend, SpendGuard, fingerprint, killAgent, killAll, killRun, resumeAgent, resumeAll, type KillScope, type RemoteKillSwitch, type GuardPolicy, type GuardPrimitive, type GuardReceipt, type GuardStep, type GuardTrailEntry } from "./guard";

export interface UncoilConfig {
  apiKey?: string;
  host?: string;
  /** Uncoil Cloud data region. Ignored when `host` is provided. Defaults to UNCOIL_REGION, then the API key's region, then EU. */
  region?: UncoilRegion;
  projectId?: string;
  /** Release and environment are copied onto observations created by this client. */
  release?: string;
  environment?: string;
  deploymentId?: string;
  sessionId?: string;
  endUserId?: string;
  tags?: string[];
  /** Metadata added to every span from this client. Metadata set on a span wins over these defaults for the same key. */
  metadata?: Record<string, unknown>;
  /**
   * Share of runs to record, from 0 (none) to 1 (all, the default). The choice is made per run, so a kept
   * run is always complete and a dropped run leaves nothing behind. Spans that report an error are still
   * kept unless `keepErrors` is false.
   */
  sampleRate?: number;
  /** Keep spans that report an error even when their run was not sampled. Defaults to true. */
  keepErrors?: boolean;
  /** Extra clean-up of prompts and answers before they leave your app. Secret removal always runs, and emails, phone numbers and card numbers are masked unless you set `pii: false`. */
  redact?: RedactionOptions;
  /** Called instead of printing a warning when the SDK has a problem sending data. */
  onError?: (error: UncoilError) => void;
  /**
   * Print one line with a link to the run when a traced run fails. On by default, except when
   * NODE_ENV or `environment` is "production".
   */
  failureLinks?: boolean;
  /** Send prompts, outputs, tool data, error messages and feedback text. Defaults to true unless UNCOIL_CAPTURE_CONTENT is false, 0, no or off. */
  captureContent?: boolean;
  /** Send inline images from prompts so the trace viewer can show them (up to 4 per step, 150 KB each). Off unless this is true or UNCOIL_CAPTURE_IMAGES is true, 1, yes or on; always off when content capture is off. */
  captureImages?: boolean;
  /** Send all text. That adds what SDKs before 0.9.0 did not send: the arguments of a function wrapped with `traceAgent` and the text it streams back, prompts, error causes, session and user of the OpenAI Agents SDK, and the text of model calls that were not recorded before. Off unless this is true or UNCOIL_CAPTURE_ALL_TEXT is true, 1, yes or on; always off when content capture is off. */
  captureAllText?: boolean;
  /** Print one line for each span sent, dropped or rejected, with HTTP status codes. Defaults to true when UNCOIL_DEBUG is 1, true, yes or on. */
  debug?: boolean;
  /** Send pending spans when a Node.js process ends: when it runs out of work, calls process.exit() or stops on an uncaught error. On by default; set to false to manage it with flush() yourself. */
  flushOnExit?: boolean;
  /** Turn the client into a no-op: nothing is sent, no warnings are printed, your code runs as usual. Defaults to true unless UNCOIL_DISABLED is true, 1, yes or on. */
  enabled?: boolean;
  /**
   * Keep each span in a file on disk until Uncoil has it, so spans from a crash or a network outage are sent
   * the next time your app starts. Off by default, because the file holds prompts and answers as plain text.
   * Pass true (or set UNCOIL_SPOOL=on) to keep them in ~/.uncoil/spool (or UNCOIL_SPOOL_DIR), or pass a folder path.
   * Needs Node.js 20.16 or later.
   */
  spool?: boolean | string;
}

export interface RedactionOptions {
  /** Mask emails, phone numbers and card numbers. On by default; set to false to send them as they are. */
  pii?: boolean;
  /** Extra patterns to mask. Strings are matched as plain text. */
  patterns?: Array<RegExp | string>;
  /** Your own last-step cleaner; its result is what gets sent. */
  fn?: (text: string) => string;
  /** What masked text is replaced with. Defaults to "[redacted]". */
  replacement?: string;
}

/** A problem the SDK ran into, with a plain-language fix in `hint`. */
export class UncoilError extends Error {
  readonly code: string;
  readonly hint: string;
  readonly status?: number;
  constructor(code: string, message: string, hint: string, status?: number) {
    super(`${message} ${hint}`);
    this.name = "UncoilError";
    this.code = code;
    this.hint = hint;
    this.status = status;
  }
}

/** Thrown when a per-run or daily cost ceiling stops an orchestrated call. */
export class CostCeilingError extends Error {
  readonly ceiling?: number;
  readonly currentCost?: number;
  readonly daily: boolean;
  /** Which ceiling stopped the call: the run cap, the project's daily cap, or one end user's daily cap. */
  readonly reason: "cost_ceiling" | "daily_cost_ceiling" | "user_cap";
  readonly code = "cost_ceiling_exceeded";
  constructor(daily: boolean, currentCost?: number, ceiling?: number, userCap = false) {
    const amounts = currentCost !== undefined && ceiling !== undefined ? `: $${currentCost.toFixed(4)} >= $${ceiling}` : ".";
    super(`${userCap ? "Daily cost ceiling for this user" : daily ? "Daily cost ceiling" : "Cost ceiling"} reached${amounts}`);
    this.name = "CostCeilingError";
    this.reason = userCap ? "user_cap" : daily ? "daily_cost_ceiling" : "cost_ceiling";
    this.ceiling = ceiling;
    this.currentCost = currentCost;
    this.daily = daily;
  }
}

function promptError(name: string, environment: string, status: number, reason?: string) {
  if (status === 401) return new UncoilError("bad_key", "Uncoil rejected the API key while resolving a prompt (401).", "Check UNCOIL_API_KEY, or create a new key on the API keys page if this one was revoked.", status);
  if (status === 404) return new UncoilError("prompt_not_found", `Prompt "${name}" has no version deployed to "${environment}" (404).`, "Check that the prompt name and environment label exist on the Prompts page.", status);
  return new UncoilError("prompt_failed", `Prompt resolution failed (${status})${reason ? `: ${reason}` : ""}.`, "Try again shortly; if it keeps happening, check the status page.", status);
}

export type UncoilRegion = "eu" | "us";

export const UNCOIL_REGION_HOSTS: Record<UncoilRegion, string> = {
  eu: "https://eu.cloud.uncoil.dev",
  us: "https://us.cloud.uncoil.dev",
};

function parseRegion(value: string | undefined): UncoilRegion | undefined {
  const normalized = value?.trim().toLowerCase();
  return normalized === "eu" || normalized === "us" ? normalized : undefined;
}

function apiKeyRegion(apiKey: string): UncoilRegion | undefined {
  if (/^uncoil_sk_live_eu_/.test(apiKey)) return "eu";
  if (/^uncoil_sk_live_us_/.test(apiKey)) return "us";
  if (/^uncoil_sk_live_/.test(apiKey)) return "eu";
  return undefined;
}

export interface SpanData {
  spanId?: string;
  runId?: string;
  spanType: string;
  input?: any;
  output?: any;
  latencyMs?: number;
  costUsd?: number;
  modelId?: string;
  toolName?: string;
  metadata?: Record<string, any>;
  parentSpanId?: string;
  sessionId?: string;
  endUserId?: string;
  deploymentId?: string;
  environment?: string;
  release?: string;
  tags?: string[];
  traceName?: string;
  inputTokens?: number;
  outputTokens?: number;
  ttftMs?: number;
  retryCount?: number;
  errorType?: string;
  errorMessage?: string;
  stackTrace?: string;
  isStreamChunk?: boolean;
  streamSequence?: number;
  streamFinal?: boolean;
  payloadFormat?: string;
  createdAt?: string;
  promptVersionId?: string;
  /** Files shown beside the step. Inline images in `input` are added here by the SDK. */
  attachments?: unknown[];
}

/** Options for `UncoilClient.feedback`. */
export interface FeedbackOptions {
  kind?: 'thumb' | 'star' | 'text';
  spanId?: string;
  reason?: string;
  comment?: string;
  endUserId?: string;
  dedupeKey?: string;
  projectId?: string;
}

/** Options for `UncoilClient.score`. */
export interface ScoreOptions {
  dataType?: 'numeric' | 'boolean' | 'categorical' | 'text';
  spanId?: string;
  comment?: string;
  projectId?: string;
}

export interface PromptResolution {
  prompt: { id: string; name: string; description?: string; type: "text" | "chat" };
  version: { id: string; version: number; content: string; variables: string[]; labels: string[]; model?: string; createdAt: number };
}

export interface PromptResolutionOptions {
  cacheTtlMs?: number;
  fallback?: PromptResolution;
}

export interface RuntimePolicy {
  enforcementMode: "observe" | "enforce";
  maxCostPerRun?: number;
  maxCostPerDay?: number;
  /** Daily ceiling per end user, counted on the server so it holds across every instance. Needs an endUserId. */
  maxCostPerUserPerDay?: number;
  fallbackChain: string[];
  retryPolicy: {
    maxAttempts: number;
    backoffMs: number;
    backoffMultiplier: number;
    retryableErrors: string[];
  };
  latencyBudgetMs?: number;
}

type CapName = "maxCostPerRun" | "maxCostPerDay" | "maxCostPerUserPerDay";
type CostDecision = { allowed: boolean; reason?: string; currentCost?: number; ceiling?: number };

export interface OrchestrateOptions<T> {
  policy: RuntimePolicy;
  call: (model: string, signal: AbortSignal) => Promise<T>;
  model: string;
  input?: any;
  calculateCost?: (result: T, model: string) => number;
  runId?: string;
  /** End user this call is for; defaults to the client's endUserId. Used by maxCostPerUserPerDay. */
  endUserId?: string;
}

/** Shared by all steps of a run: the error of its last streamed model call, until a later model call works. */
type BrokenStream = { error?: Error };

/** True when the agent gave no answer of its own: nothing at all, or a chat response that only carries the stream's error. */
function hasNoAnswer(output: unknown): boolean {
  if (output === undefined || output === null) return true;
  if (typeof output !== 'string') {
    // The items of an agent that streams its answer. Array.isArray throws for a revoked proxy.
    try { return Array.isArray(output) && output.every(hasNoAnswer); } catch { return false; }
  }
  return !output.trim() || (/^data: ?\{"type":"error"/m.test(output) && !/^data: ?\{"type":"text-delta"/m.test(output));
}

/**
 * The current run and step for this async call chain. AsyncLocalStorage keeps concurrent runs apart, so steps
 * from two agents running at once do not land in each other's trace. A queue that both use can start a job from the wrong
 * chain, so its jobs need `AsyncResource.bind`.
 */
type StepContext = { runId: string; spanId?: string; traceName?: string; client?: UncoilClient; agent?: AgentScope; stepLimit?: StepLimit; guard?: SpendGuard; brokenStream?: BrokenStream; chainId?: string };
const { AsyncLocalStorage } = builtin("node:async_hooks", () => require("node:async_hooks") as typeof import("node:async_hooks"));
const stepContext = new AsyncLocalStorage<StepContext>();
setCurrentAgent(() => stepContext.getStore()?.agent);
setKeepContext(() => {
  const context = stepContext.getStore();
  return (fn) => context ? stepContext.run(context, fn) : fn();
});

/** The innermost step in progress: one of ours, or the LangChain or LangGraph step that was started inside it. */
function activeStep() {
  const context = stepContext.getStore();
  const chainId = currentChainId();
  const chain = chainId && chainId !== context?.chainId ? openChainSteps.get(chainId) : undefined;
  return chain ? { ...context, ...chain, chainId } : context;
}

/** What describes a whole run, so every step in it carries the same values. */
type RunFields = Pick<SpanData, 'sessionId' | 'endUserId' | 'environment' | 'release' | 'deploymentId' | 'tags'>;

/** The agent a step belongs to. A traced agent called while it is `open` joins its run. */
interface AgentScope {
  /** The client of the run's outermost agent, which decides about sampling. */
  client: UncoilClient;
  /** Called inside another agent, so its steps take the run's fields before those of their own client. */
  nested: boolean;
  fields: RunFields;
  open: boolean;
}

export function currentRunId() {
  return activeStep()?.runId || readEnv('UNCOIL_CURRENT_RUN_ID') || 'unknown';
}

/** Inside a nested agent: the run it is part of. Another client started that run, and its values and sampling hold for all of it. */
function outerRun(runId?: string): AgentScope | undefined {
  const context = stepContext.getStore();
  return context?.agent?.nested && (!runId || runId === context.runId) ? context.agent : undefined;
}

export function currentTraceContext() { return activeStep(); }
/** The Spend Guard of the run in progress, if it has one: use it to `checkpoint(state)` or pass `signal` to your own calls. */
export function currentGuard() { return stepContext.getStore()?.guard; }
/** `cut: false` is for text that still goes through `ingest`, which cuts it to size after the caller's own redaction. That cleans it too, so a long text is not cleaned twice. */
export function integrationPayload(value: unknown, options?: { cut?: boolean }) {
  if (options?.cut !== false) return payload(value);
  const text = textOf(value);
  return text.length > FIRST_CUT_CHARS ? text : hideSecrets(text);
}

export function currentSpanId() {
  return activeStep()?.spanId;
}

export const MAX_PAYLOAD_CHARS = 10_000;
export const MAX_STACK_TRACE_CHARS = 4_000;
const LONG_WORD = String.raw`(?<![A-Za-z0-9_-])(?=[A-Za-z0-9_-]{11,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8})([A-Za-z0-9_-]*?)`;
const SECRET_PATTERNS: RegExp[] = [
  // The user name and password in an address, such as postgres://user:password@host.
  /(?<=:\/\/)[^\s/@:"'\\]{0,200}:[^\s/@"'\\]{1,300}(?=@)/g,
  /\bbearer\s+[a-z0-9._~+/=-]{12,}/gi,
  /\b(?:sk|pk|rk)[-_](?:live|test|proj|ant)?[-_]?[A-Za-z0-9_-]{16,}/g,
  // It looks once per word whether the word has the three parts. Trying every "eyJ" in a long word takes a time that grows with the square of its length.
  new RegExp(LONG_WORD + String.raw`\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}`, "g"),
  // A whole private key: its last lines are not recognised as one when the first line is left out at a cut.
  /-----BEGIN [A-Z ]{0,30}PRIVATE KEY-----(?:(?!-----BEGIN)[^"])*?-----END [A-Z ]{0,30}PRIVATE KEY-----/g,
  // Provider token formats with a fixed prefix: GitHub, AWS access key ids, Slack, Google API keys and npm.
  /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{22,}|AKIA[0-9A-Z]{16}|xox[abposr]-[A-Za-z0-9-]{10,}|AIza[0-9A-Za-z_-]{35}|npm_[A-Za-z0-9]{36})(?![A-Za-z0-9_])/g,
];
/**
 * The patterns with MORE in their name look again for values that stand right after something else. Text is mostly masked as JSON, where a
 * line break is written as a backslash and an "n", and a letter can be "\u" and four digits: those are not part of the value after them.
 */
const START = String.raw`(?:(?<=\\[bfnrt])|(?<=\\u[0-9a-fA-F]{4})|(?<![A-Za-z0-9_]))`;
const END = String.raw`(?![A-Za-z0-9_])`;
const MORE_SECRET_PATTERNS: RegExp[] = [
  new RegExp(START + String.raw`bearer\s+[a-z0-9._~+/=-]{12,}`, "gi"),
  new RegExp(START + String.raw`(?:sk|pk|rk)[-_](?:live|test|proj|ant)?[-_]?[A-Za-z0-9_-]{16,}`, "g"),
  new RegExp(LONG_WORD + START + String.raw`eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}`, "g"),
  new RegExp(START + String.raw`(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{22,}|AKIA[0-9A-Z]{16}|xox[abposr]-[A-Za-z0-9-]{10,}|AIza[0-9A-Za-z_-]{35}|npm_[A-Za-z0-9]{36})` + END, "g"),
];
// The optional backslashes let it match JSON that was serialised into a string first, such as model tool call arguments.
const SECRET_FIELD = /((?:api[_-]?key|password|secret|token)\\*["']?\s*[:=]\s*(?:\\*["'])?)(?:\\+(?!["'\\])|[^\s"',}\\]){6,1000}/gi;
// A backslash belongs to the value unless it is the escape of a closing quote, so passwords with backslashes are masked whole.
// The rest of a value is matched in pieces, because one match of several million characters overflows the stack of the regex engine.
const SECRET_FIELD_REST = /(?:\\+(?!["'\\])|[^\s"',}\\]){1,1000}/y;

function hideSecretFields(text: string): string {
  let out = "";
  let last = 0;
  SECRET_FIELD.lastIndex = 0;
  for (let match = SECRET_FIELD.exec(text); match; match = SECRET_FIELD.exec(text)) {
    const start = match.index + match[1].length;
    out += text.slice(last, match.index);
    SECRET_FIELD_REST.lastIndex = last = SECRET_FIELD.lastIndex;
    while (SECRET_FIELD_REST.test(text)) last = SECRET_FIELD_REST.lastIndex;
    SECRET_FIELD.lastIndex = last;
    out += hideField(match[1], text.slice(start, last));
  }
  return last ? out + text.slice(last) : text;
}

/** The mask for a secret field. JSON writes a number or a list of them without quotes, so the mask brings the quotes of the field name along. */
function hideField(name: string, value: string): string {
  if (value.length > 1_000) return `${name}[redacted]`;
  const quote = /(\\{0,32}["'])\s*[:=]\s*$/.exec(name)?.[1];
  // Line breaks and tabs between the parts are written out in JSON that was serialised into a string first.
  if (quote && /^(?:[[\]{]|\\+[nrt])+$/.test(value)) return name + value;
  const bare = quote && /^((?:\[|\\+[nrt])*)(?:-?\d[\d.eE+-]*|true|false|null)((?:\]|\\+[nrt])*)$/.exec(value);
  return bare ? `${name}${bare[1]}${quote}[redacted]${quote}${bare[2]}` : `${name}[redacted]`;
}

const MESSAGE_ROLES: Record<string, string> = { AIMessage: 'assistant', HumanMessage: 'user', SystemMessage: 'system', ToolMessage: 'tool', FunctionMessage: 'tool' };

/** A LangChain message serialises as its class and constructor arguments. This gives the chat message inside it, or undefined for any other value. */
function langChainMessage(val: any): Record<string, unknown> | undefined {
  if (val.lc !== 1 || val.type !== 'constructor' || !val.kwargs || !Array.isArray(val.id) || !val.id.includes('messages')) return undefined;
  const { content, name, tool_calls: calls, tool_call_id, invalid_tool_calls: invalid, status, artifact } = val.kwargs;
  const role = MESSAGE_ROLES[String(val.id.at(-1)).replace(/Chunk$/, '')] ?? val.kwargs.role;
  if (!role) return undefined;
  return {
    role,
    content,
    // What the provider sent beside the text, such as a refusal, the reasoning or tool calls in its own format.
    ...val.kwargs.additional_kwargs,
    ...(name ? { name } : {}),
    ...(Array.isArray(calls) && calls.length ? {
      tool_calls: calls.map((call) => ({ id: call?.id, type: 'function', function: { name: call?.name, arguments: toJson(call?.args ?? {}) } })),
    } : {}),
    ...(Array.isArray(invalid) && invalid.length ? { invalid_tool_calls: invalid } : {}),
    ...(tool_call_id ? { tool_call_id } : {}),
    ...(status === 'error' ? { status } : {}),
    ...(artifact !== undefined ? { artifact } : {}),
  };
}

/** JSON replacer that leaves out image data unless told to keep it, and writes BigInt as text, Map as entry pairs, Set as arrays, Error as name and message, LangChain messages as chat messages, and cycles as "[Circular]"; repeated non-cyclic references stay intact. */
function safeReplacer(keepImages = false, count?: (value: unknown) => void): (this: unknown, key: string, value: unknown) => unknown {
  const originals: unknown[] = [];
  const emitted: unknown[] = [];
  return function (this: unknown, key, original) {
    const val = keepImages ? original : withoutImage(this, key, original);
    count?.(val);
    if (typeof val === 'bigint') return val.toString();
    if (typeof val !== 'object' || val === null) return val;
    while (emitted.length > 0 && emitted[emitted.length - 1] !== this) { emitted.pop(); originals.pop(); }
    if (originals.includes(val)) return '[Circular]';
    const out = plainForm(val);
    originals.push(val);
    emitted.push(out);
    return out;
  };
}

const plainForm = (val: object): object => val instanceof Map ? [...val.entries()]
  : val instanceof Set ? [...val.values()]
  : val instanceof Error ? { name: val.name, message: val.message }
  : langChainMessage(val) ?? val;

/** JSON of any value without its image data. One that is very large, or whose objects point at each other, is shortened. */
function toJson(value: unknown): string | undefined {
  return boundedJson(value, () => JSON.stringify(value, safeReplacer(false, createBudget())), (holder, key, original) => {
    const val = withoutImage(holder, key, original);
    return typeof val === 'bigint' ? val.toString() : typeof val === 'object' && val !== null ? plainForm(val) : val;
  });
}

/** An input or output as text, without image data. Images that may be sent travel as attachments. */
function textOf(value: unknown): string {
  if (value === undefined || value === null) return '';
  if (typeof value === 'string') return hideImageData(value);
  try { return toJson(value) ?? String(value); } catch { /* text below */ }
  try { return hideImageData(String(value)); } catch { return '[could not be read]'; }
}

/** Remove obvious secrets. */
function hideSecrets(text: string): string {
  // Without a group the second argument is the position of the match, a number.
  const hide = (_match: string, kept: unknown) => (typeof kept === "string" ? kept : "") + "[redacted]";
  // The patterns for "eyJ" tokens read ahead to the end of a word, which overflows the stack on a word of several million characters.
  const hideAll = (patterns: RegExp[]) => {
    for (const pattern of patterns) if (!pattern.source.includes("eyJ") || text.includes("eyJ")) text = text.replace(pattern, hide);
  };
  hideAll(SECRET_PATTERNS);
  text = hideSecretFields(text);
  hideAll(MORE_SECRET_PATTERNS);
  return text;
}

/**
 * Cleans a text and cuts it to size. Cleaning takes a time that grows with the text, and it runs on the app's own thread, so a long text
 * is cut to about `FIRST_CUT_CHARS` before it. That cut lies far outside what is sent. Where it could show in the result after all, the
 * whole text is cleaned, so a secret that the cut went through never stays behind in half.
 */
function cleanAndCut(text: string, clean: (text: string) => string): string {
  const first = text.length > FIRST_CUT_CHARS ? cutFirst(text) : undefined;
  if (first !== undefined) {
    const cleaned = clean(first);
    const short = cleaned.length < 2 * MAX_PAYLOAD_CHARS ? undefined : cutText(cleaned, MAX_PAYLOAD_CHARS);
    if (short !== undefined && !isCutFirst(short)) return short;
  }
  return cutText(clean(text), MAX_PAYLOAD_CHARS);
}

/** The first `max` characters of a cleaned text, such as a stack trace, where the lines nearest to the failure come first. */
function cleanStart(text: string, clean: (text: string) => string, max: number): string {
  const first = text.length > FIRST_CUT_CHARS ? firstPart(text) : undefined;
  const cleaned = first === undefined ? '' : clean(first);
  if (cleaned.length >= 2 * max) return cleaned.slice(0, max);
  return clean(text).slice(0, max);
}

/** An input or output as it is sent: cleaned and cut to size. */
const payload = (value: unknown) => cleanAndCut(textOf(value), hideSecrets);

/** Leave image data out of metadata and cut values longer than the payload cap so one oversized value cannot push the span past the server's body limit. */
function capMetadata(metadata: Record<string, unknown>): Record<string, unknown> {
  const capped: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(metadata)) {
    let text: string | undefined;
    if (typeof value === 'string') text = hideImageData(value);
    else if (value !== null && typeof value === 'object') {
      // A value that cannot be read must not cost the whole step.
      try { text = toJson(value); } catch { capped[key] = '[could not be read]'; continue; }
    }
    capped[key] = text !== undefined && text.length > MAX_PAYLOAD_CHARS
      ? cutText(text, MAX_PAYLOAD_CHARS)
      : text?.includes(IMAGE_NOTE) || text?.includes(' bytes not sent]') ? (typeof value === 'string' ? text : JSON.parse(text)) : value;
  }
  return capped;
}

/** Costs and counts ingest accepts: finite and not negative. */
const isUsableNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0;

/** Email lengths are capped at the address limits (64 local, 255 domain) so a long run of address characters cannot make the match quadratic. */
const PII_PATTERNS: RegExp[] = [
  /[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,255}\.[A-Za-z]{2,}/g,
  // A plus sign and 9 to 15 digits is a phone number in any grouping. Without the plus sign it can be an order number, so
  // then only the usual groups count.
  /(?<![\w.+])\+(?!\d+\.\d+(?![\d.]))[1-9](?:[ .()-]{0,2}\d){8,14}(?!\w)|(?<![\w.])\+?\d{1,3}[\s.-]?\(?\d{2,4}\)?[\s.-]\d{3,4}[\s.-]\d{3,4}\b/g,
];

/** Index where a run of trailing characters from `chars` begins; a single backwards scan, so it stays linear on any input. */
function trailingEnd(text: string, chars: string): number {
  let end = text.length;
  while (end > 0 && chars.includes(text[end - 1])) end--;
  return end;
}

const CARD_NUMBER = /\b(?:\d[ -]?){13,19}\b/g;
// These run beside the ones above and hide more. See START.
const MORE_EMAILS = /[A-Za-z0-9\u00c0-\u024f._%+-]{1,64}@[A-Za-z0-9\u00c0-\u024f.-]{1,255}\.[A-Za-z]{2,}/g;
/** A name in letters such as Cyrillic or Chinese, up to the punctuation before it. This one runs last: a phone number right before it would no longer stand alone. */
const OTHER_EMAILS = /(?<![\ud800-\udbff])[^\x00-\xbf\u2000-\u206f\u3000-\u303f\uff00-\uff20]{1,64}@[A-Za-z0-9\u00c0-\u024f.-]{1,255}\.[A-Za-z]{2,}/g;
const MORE_PHONES = new RegExp(START + String.raw`(?<!\.)(?:\+(?!\d+\.\d+(?![\d.]))[1-9](?:[ .()-]{0,2}\d){8,14}|\+?\d{1,3}[\s.-]?\(?\d{2,4}\)?[\s.-]\d{3,4}[\s.-]\d{3,4})` + END, "g");
const MORE_CARDS = new RegExp(START + String.raw`(?:\d[ -]?){13,19}` + END, "g");
/** The usual groups of a card number, so it is also found beside another number, such as its expiry date. */
const CARD_GROUPS = new RegExp(START + String.raw`(?:(?:4\d|5[1-5]|2[2-7]|6\d|3[0-9])\d\d([ -]?)\d{4}\1\d{4}\1\d{4}|3[47]\d\d([ -]?)\d{6}\2\d{5})` + END, "g");

/** Card-number check, so long ids and timestamps are left alone. */
function passesLuhn(digits: string): boolean {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) { d *= 2; if (d > 9) d -= 9; }
    sum += d;
  }
  return sum % 10 === 0;
}

/** Whether the digits at `at` are the decimals of a number such as 0.5647800668523641. After any whole number but 0, digits
 *  with the shape of a real card still count as a card, as in "1.4242424242424242". */
function areDecimals(digits: string, text: string, at: number): boolean {
  const before = /(?<![\w.])(\d{1,9})\.$/.exec(text.slice(Math.max(0, at - 11), at));
  return !!before && /^\d{7}/.test(digits) && (/^0+$/.test(before[1]) || digits.search(CARD_GROUPS) !== 0);
}

/** Every email has an "@", and every phone or card number has nine digits close together. Most lines have neither. */
const MAYBE_PERSONAL = /@|(?:\d\D{0,3}){8}\d/;
/** The start of a string in JSON text, or a number outside one that is long enough for a card. */
const JSON_VALUE = /"|-?\d[\d.eE+-]{12,}/g;

/** Where the JSON string that opens at `start` ends. One expression for the whole string runs out of stack on millions of escapes. */
function jsonStringEnd(text: string, start: number): number {
  for (let end = text.indexOf('"', start + 1); ; end = text.indexOf('"', end + 1)) {
    let slashes = 0;
    while (text[end - 1 - slashes] === "\\") slashes++;
    if (slashes % 2 === 0) return end + 1;
  }
}

/**
 * Masks the strings and numbers of a JSON text one by one, as the values they stand for, so a mask never takes a piece of an
 * escape such as "\n" or leaves a number without quotes. Returns undefined for any other text.
 */
function maskJson(text: string, mask: (value: string) => string): string | undefined {
  if (!/^\s*["{[]/.test(text)) return undefined;
  try { JSON.parse(text); } catch { return undefined; }
  // Letters stay written as they were, so a pattern of the caller that is written for escapes still finds them.
  const isEscaped = !/[^\x00-\x7f]/.test(text);
  const next = new RegExp(JSON_VALUE);
  let output = "", done = 0;
  for (let found = next.exec(text); found; found = next.exec(text)) {
    const at = found.index, end = found[0] === '"' ? jsonStringEnd(text, at) : at + found[0].length;
    next.lastIndex = end;
    const raw = text.slice(at, end);
    const value: string = found[0] === '"' ? JSON.parse(raw) : raw;
    if (!/[@\d]/.test(value)) continue;
    // An id or date alone is left readable, but not behind a name such as "cookie", so that name has to come along.
    const named = !/^["{[]/.test(value) && SECRET_CONTEXT.test(text.slice(Math.max(0, at - 128), at + 1)) ? "token:" : "";
    const masked = mask(named + value).slice(named.length);
    if (masked === value) continue;
    const written = JSON.stringify(masked);
    output += text.slice(done, at) + (isEscaped ? written.replace(/[^\x00-\x7f]/g, (letter) => `\\u${letter.charCodeAt(0).toString(16).padStart(4, "0")}`) : written);
    done = end;
  }
  return output + text.slice(done);
}

/** Build the clean-up for `redact`. Emails, phone numbers and card numbers are masked unless `pii: false`. */
export function buildRedactor(options?: RedactionOptions): ((text: string) => string) | undefined {
  return redactorFor(options, (text, rule) => rule(text));
}

function redactorFor(options: RedactionOptions | undefined, run: (text: string, rule: (text: string) => string) => string): ((text: string) => string) | undefined {
  const replacement = options?.replacement ?? "[redacted]";
  const patterns: RegExp[] = [];
  const maskPii = options?.pii !== false;
  if (!options) options = {};
  for (const pattern of options.patterns ?? []) {
    if (typeof pattern === "string") {
      if (pattern) patterns.push(new RegExp(pattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g"));
    } else patterns.push(new RegExp(pattern.source, pattern.flags.includes("g") ? pattern.flags : `${pattern.flags}g`));
  }
  if (!patterns.length && !maskPii && !options.fn) return undefined;
  const maskCard = (m: string, ...rest: unknown[]) => {
    const d = m.replace(/\D/g, "");
    if (d.length < 13 || !passesLuhn(d) || areDecimals(m, rest[rest.length - 1] as string, rest[rest.length - 2] as number)) return m;
    return replacement + m.slice(trailingEnd(m, " -"));
  };
  const ownRules = (text: string) => {
    for (const pattern of patterns) text = text.replace(pattern, replacement);
    return options!.fn ? unrecorded(() => options!.fn!(text)) : text;
  };
  const maskPersonal = (text: string) => {
    text = redactNumericParts(text, (part) => part.replace(CARD_NUMBER, maskCard).replace(CARD_GROUPS, maskCard));
    // The email rules are slow on a long word, such as an encoded file.
    if (text.includes("@")) text = text.replace(PII_PATTERNS[0], replacement);
    text = redactNumericParts(text, (part) => part.replace(PII_PATTERNS[1], replacement));
    if (text.includes("@")) text = text.replace(MORE_EMAILS, replacement);
    text = redactNumericParts(text, (part) => part.replace(MORE_PHONES, replacement));
    text = redactNumericParts(text, (part) => part.replace(MORE_CARDS, maskCard));
    return text.includes("@") ? text.replace(OTHER_EMAILS, replacement) : text;
  };
  // Line by line and column by column, so the numbers of a table do not add up to a phone number.
  const maskLines = (text: string) => text.split(/([\b\f\n\r\t])/).map((line) => MAYBE_PERSONAL.test(line) ? maskPersonal(line) : line).join("");
  const maskValue = (value: string): string => maskJson(value, maskValue) ?? maskLines(value);
  return (text: string) => {
    if (maskPii) text = maskJson(text, maskValue) ?? maskPersonal(text);
    return patterns.length || options!.fn ? run(text, ownRules) : text;
  };
}

/** Stable number in [0, 1) for a run id, so every span of a run gets the same sampling decision. */
export function sampleBucket(runId: string): number {
  let hash = 2166136261;
  for (let i = 0; i < runId.length; i++) {
    hash ^= runId.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) / 4294967296;
}

/** Longest an ingest, feedback or score request may take, so a hung network cannot hold sockets open. */
const REQUEST_TIMEOUT_MS = 10_000;
/** A cost check sits in front of a model call, so it gives up sooner than other requests. */
const COST_CHECK_TIMEOUT_MS = 5_000;
/** Sums of floats fall just short (ten $0.10 calls make 0.9999999999999999), which has to count as reached. */
const ROUNDING_USD = 1e-9;
/** Runs, days and users whose spend one client remembers; the least recently used is dropped past this. */
const MAX_OWN_SPEND_PERIODS = 1_000;
/** Most spans one client keeps waiting or in flight; further spans are dropped so a slow or unreachable host cannot grow memory without bound. */
export const MAX_IN_FLIGHT_SPANS = 5_000;
/** Room on top of that, and of the characters below, for the spans that end a run: without them a run that did end stays open. */
const MAX_EXTRA_RUN_ENDS = 1_000;
const MAX_EXTRA_RUN_END_CHARS = 4 * 1024 * 1024;
/** Requests one client has open at once, and how many of them for the same run. Uncoil adds up a run one span at a time, so more of them only get in each other's way. */
const MAX_OPEN_REQUESTS = 100;
const MAX_OPEN_REQUESTS_PER_RUN = 16;
/**
 * Open requests per client after a "too many requests" answer, and how many spans Uncoil takes before one more is opened.
 * Everything open when the limit is reached is refused, and many refusals pause a Free key, so a small limit starts at one.
 */
const MAX_OPEN_REQUESTS_NEAR_LIMIT = 16;
const SPANS_TAKEN_PER_EXTRA_REQUEST = 100;
const SMALL_LIMIT_PER_MINUTE = 1_000;
/** How often one span is offered again after "too many requests". After that it is dropped, or stays on disk for the next start with `spool` on. */
const MAX_RATE_LIMIT_RETRIES = 10;
/** The rate limit is counted per minute, so no pause for it needs to be longer. */
const MAX_RATE_LIMIT_PAUSE_MS = 60_000;
/** While Uncoil is unreachable: the first pause between tries. It doubles up to the longest. */
const FIRST_OUTAGE_PAUSE_MS = 2_000;
const MAX_OUTAGE_PAUSE_MS = 30_000;
/** How long a span is kept for another try, and how much text may wait, so a long outage or a burst of steps cannot fill the app's memory. */
const MAX_OUTAGE_WAIT_MS = 10 * 60_000;
const MAX_WAITING_CHARS = 32 * 1024 * 1024;
/** While Uncoil answers, this many spans may wait however large they are, such as parallel steps with images. */
const MAX_SPANS_OF_ANY_SIZE = 1_000;
/** A span that keeps failing while Uncoil takes others is given up on after this many times, so it cannot hold the rest back. */
const MAX_FAILURES_WHILE_UP = 5;
/** How long a finished script waits for an outage to end. */
const OUTAGE_EXIT_WAIT_MS = 3_000;
/** After this much outage a flush no longer waits for the next try, whatever its timeout. */
const OUTAGE_FLUSH_WAIT_MS = 60_000;
/** A flush of up to this long waits for the tries under way in an outage, not for the next one, so a web request that flushes stays quick. */
const DEFAULT_FLUSH_MS = 10_000;
/** After a request that got no answer in time, how long all clients leave the process without one, so a finished script can end. */
const QUIET_AFTER_TIMEOUT_MS = 5_000;
const TIMEOUT_RECHECK_MS = 1_000;
/** Most tags, and longest tag, the ingest route accepts on one span. */
const MAX_TAGS = 20;
const MAX_TAG_LENGTH = 64;

/** Statuses of a gateway in front of Uncoil that gets no answer (502, 504, Cloudflare's 52x), and of a route whose storage is briefly unavailable (503). */
function isOutageStatus(status: number) {
  return (status >= 502 && status <= 504) || (status >= 520 && status <= 530);
}

/** Delay before the quick second try of an ingest request: Retry-After as seconds or an HTTP date, defaulting to 1s and capped at 5s. */
function retryAfterMs(header: string | null): number {
  const value = header?.trim();
  let seconds = value ? Number(value) : NaN;
  if (value && Number.isNaN(seconds)) seconds = (Date.parse(value) - Date.now()) / 1000;
  return Math.min(Number.isFinite(seconds) ? Math.max(seconds, 0) : 1, 5) * 1000;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRetryableError(error: unknown, retryableErrors: string[]): boolean {
  if (!(error instanceof Error)) return false;
  if (error.name === "AbortError") return false; // AbortError is never retryable
  const msg = error.message.toLowerCase();
  const name = (error as any).name?.toLowerCase?.() ?? "";
  const status = (error as any).status ?? (error as any).statusCode ?? 0;

  for (const code of retryableErrors) {
    switch (code) {
      case "timeout":
        if (msg.includes("timeout") || msg.includes("timed out") || name === "timeouterror") return true;
        break;
      case "5xx":
        if (status >= 500 && status < 600) return true;
        break;
      case "429":
        if (status === 429 || msg.includes("rate limit") || msg.includes("too many requests")) return true;
        break;
      case "rate_limit":
        if (status === 429 || msg.includes("rate limit") || msg.includes("throttl")) return true;
        break;
      case "overloaded":
        if (msg.includes("overloaded") || msg.includes("capacity") || msg.includes("busy")) return true;
        break;
    }
  }
  return false;
}

/** A span that waits for its turn to be sent. `done` is called once, when Uncoil took it or it was given up on. */
type WaitingSpan = { body: string; spanId: string; runId: string; name: string; refusals: number; queuedAt: number; failuresWhileUp: number; acceptedAtStart: number; acceptedAtFailure?: number; failures: number; notBefore: number; accepted?: boolean; done: (accepted: boolean) => void };

const pendingSends = new Set<Promise<unknown>>();
/** Counts flush() calls, so a streamed answer can tell that its route sends its spans before it returns. */
let flushCalls = 0;
/** How long the end of such an answer may wait for the run's last spans. */
const STREAM_END_WAIT_MS = 2_000;
/** For each span send, the time before which its client sends nothing because of a pause (0 when it is sending, Infinity when a caller that does not want to wait for the next try in an outage should go on). */
const heldUntil = new WeakMap<Promise<unknown>, (waitsForNextTry: boolean) => number>();
/** Waiting flushes, called when a client starts such a pause. */
const pauseListeners = new Set<() => void>();

async function waitFor(sends: Set<Promise<unknown>>, timeoutMs: number, waitsForNextTry = timeoutMs > DEFAULT_FLUSH_MS): Promise<boolean> {
  if (sends.size === 0) return true;
  const deadline = clock() + timeoutMs;
  let onPause = () => {};
  let timer: ReturnType<typeof setTimeout> | undefined;
  // setTimeout fires immediately for Infinity or anything above 2^31-1 ms, so cap the wait at the largest delay it accepts.
  const delay = Number.isNaN(timeoutMs) ? 0 : Math.min(timeoutMs, 2_147_483_647);
  const timedOut = new Promise<false>((resolve) => { timer = setTimeout(() => resolve(false), delay); });
  try {
    // Sends queued while waiting (a final span emitted by work still unwinding) are awaited too.
    const drained = (async () => {
      while (sends.size > 0) await Promise.allSettled([...sends]);
      return true as const;
    })();
    // When nothing more can be sent before the deadline, waiting for it would only hold up the app.
    const held = new Promise<false>((resolve) => {
      onPause = () => { if (sends.size > 0 && [...sends].every((send) => (heldUntil.get(send)?.(waitsForNextTry) ?? 0) >= deadline)) resolve(false); };
    });
    pauseListeners.add(onPause);
    onPause();
    return await Promise.race([drained, held, timedOut]);
  } finally {
    pauseListeners.delete(onPause);
    clearTimeout(timer);
  }
}

/**
 * Wait until every span sent by any Uncoil client so far has finished sending.
 * Call it before a short script or serverless request handler returns.
 * Resolves to false if sends are still in flight after `timeoutMs`, or at once when Uncoil asked for a longer pause than that. While Uncoil is unreachable, only a timeout over 10 seconds waits for the next try, for up to a minute.
 */
export function flush(timeoutMs = 10_000): Promise<boolean> {
  flushCalls++;
  return waitFor(pendingSends, timeoutMs);
}

let exitFlushInstalled = false;
/** When the script first ran out of work. */
let finishedAt: number | undefined;
/** Over all clients: requests under way, and when the last one ran out of time and the last one was accepted. */
let openInProcess = 0;
let lastTimeoutAt = 0;
let lastAcceptedAt = 0;
/**
 * For each address of Uncoil, over all clients. Node.js looks up names on a few threads that the whole app shares, and a name that gets
 * no answer holds one of them for many seconds, so several requests at once would stop the app's own connections. So one request goes
 * first, and all clients send once a try got an answer. After a try that failed quickly the next one starts at once, still one at a
 * time: a name that failed in a moment can get no answer at all a second later. After a slow failure one request is made at a time.
 * `askedAt` is when the first of the `tries` under way began. `hangs`: the last request that failed got no answer in time, so another
 * one could take as long.
 */
type Address = { lastTry: "answered" | "failed quickly" | "failed slowly"; hangs: boolean; requests: number; tries: number; askedAt: number; waiting: Set<() => void> };
/** A try that fails sooner than this did not wait for a name, and one that takes longer without a name to look up waits for its answer. */
const SLOW_NAME_MS = 250;
const addresses = new Map<string, Address>();
function addressOf(url: string): Address {
  let address = addresses.get(url);
  if (!address) addresses.set(url, address = { lastTry: "failed slowly", hangs: false, requests: 0, tries: 0, askedAt: Infinity, waiting: new Set() });
  return address;
}
function wakeAll(address: Address) {
  const waiting = [...address.waiting];
  address.waiting.clear();
  for (const wake of waiting) wake();
}
/** Whether a name is being looked up somewhere in the app. */
const isLookingUp = () => typeof process !== "undefined" && process.getActiveResourcesInfo?.().includes("GetAddrInfoReqWrap") === true;
/** Whether the first try under way takes long for another reason than a name: then others need not wait for it. */
const isSlowAnswer = (address: Address) => clock() >= address.askedAt + SLOW_NAME_MS && !isLookingUp();

// Node.js emits beforeExit when the event loop empties, so a short script finishes its sends before it ends.
// process.exit() and uncaught errors skip beforeExit and only emit exit, where nothing asynchronous runs any more.
function installExitFlush() {
  if (exitFlushInstalled) return;
  const proc = (globalThis as { process?: { on?: (event: string, listener: () => void) => unknown } }).process;
  if (typeof proc?.on !== "function") return;
  exitFlushInstalled = true;
  proc.on("beforeExit", () => { finishedAt ??= clock(); return waitFor(pendingSends, DEFAULT_FLUSH_MS, true); });
  proc.on("exit", () => {
    noteOpenSteps(); // without them a run cut off here has only its good steps, and reads as completed
    sendUnsentSpans();
  });
}

function isLatencyAbort(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}

export class UncoilClient {
  protected apiKey: string;
  private setupError?: UncoilError;
  protected host: string;
  protected ingestUrl: string;
  protected projectId?: string;
  private checkCostUrl: string;
  private disabled = false;
  private _lastFailOpen: boolean = false;
  private ownSpend = new Map<string, number>();
  private promptCache = new Map<string, { value: PromptResolution; expiresAt: number }>();
  private release?: string;
  private environment?: string;
  private deploymentId?: string;
  private sessionId?: string;
  private endUserId?: string;
  private tags?: string[];
  private defaultMetadata?: Record<string, unknown>;
  private sampleRate = 1;
  private keepErrors = true;
  private redactor?: (text: string) => string;
  private hasOwnRules: boolean;
  private onError?: (error: UncoilError) => void;
  private warned = new Set<string>();
  private failureLinks: boolean;
  private contentAllowed: boolean;
  private allTextAllowed: boolean;
  private captureImages: boolean;
  private debug: boolean;
  private pending = new Set<Promise<unknown>>();
  private pendingAll = new Set<Promise<unknown>>();
  private spool: Spool | null = null;
  private canTurnOnSpool = false;
  private notesRuns = false;
  private flushOnExit: boolean;

  constructor(config: UncoilConfig = {}) {
    const cwd = workingDirectory();
    // With a key from elsewhere, the project and address in the file may belong to another key, so only
    // UNCOIL_CAPTURE_CONTENT=false is taken from it.
    const hasKey = Boolean(config.apiKey || readEnv('UNCOIL_API_KEY'));
    if (cwd) loadUncoilEnv(cwd, undefined, hasKey);
    const enabled = resolveEnabled(config.enabled);
    this.disabled = !enabled;
    // A disabled client behaves like one without a key: every send path already returns early.
    this.apiKey = enabled ? (config.apiKey || readEnv('UNCOIL_API_KEY') || '').trim() : '';
    this.onError = config.onError;
    this.flushOnExit = config.flushOnExit !== false;
    if (this.flushOnExit) installExitFlush();
    this.contentAllowed = resolveCaptureContent(config.captureContent);
    this.captureImages = resolveCaptureImages(config.captureImages);
    this.allTextAllowed = resolveCaptureAllText(config.captureAllText);
    this.debug = config.debug ?? /^(1|true|yes|on)$/i.test((readEnv('UNCOIL_DEBUG') ?? '').trim());
    if (config.sampleRate !== undefined && !(typeof config.sampleRate === "number" && Number.isFinite(config.sampleRate) && config.sampleRate >= 0 && config.sampleRate <= 1)) {
      throw new UncoilError("bad_sample_rate", `sampleRate must be a number from 0 to 1, but got ${String(config.sampleRate)}.`, "Use 1 to record every run, 0.1 to record about one in ten.");
    }
    this.sampleRate = config.sampleRate ?? 1;
    this.keepErrors = config.keepErrors ?? true;
    this.hasOwnRules = Boolean(config.redact?.patterns?.length || config.redact?.fn);
    this.redactor = redactorFor(config.redact, (text, rule) => withRule(text, MAX_PAYLOAD_CHARS, rule));
    if (enabled && !this.apiKey) {
      this.report(new UncoilError("missing_key", "No Uncoil API key was found, so nothing will be recorded.", `Pass { apiKey } to the client, set the UNCOIL_API_KEY environment variable, or add it to .env or .env.local. You can create a key on the API keys page of your dashboard.${whereEnvWasLookedFor(cwd)}${keyUnderAnotherName()}`));
    } else if (enabled && !/^uncoil_sk_live_/.test(this.apiKey)) {
      const stray = /^(["'`]|Bearer\s)/i.test(this.apiKey) ? " The value starts with a quote or \"Bearer \"; paste only the key itself." : "";
      this.report(new UncoilError("odd_key", "That API key does not look like an Uncoil key (they start with uncoil_sk_live_).", `${ODD_KEY_FIX}${stray}`));
    }
    // With no region set, the key's own region picks the host, so a US key works without extra config.
    const keyRegion = apiKeyRegion(this.apiKey);
    // A wrong address, region or key region is reported like a wrong key: the client records nothing and the app runs on.
    let problem: UncoilError | undefined;
    if (keyRegion && isMaskedKey(this.apiKey)) {
      problem = new UncoilError("masked_key", "That is a shortened copy of an Uncoil API key, so nothing will be recorded.", MASKED_KEY_FIX);
    }
    const requestedRegion = config.region ?? readEnv('UNCOIL_REGION');
    if (requestedRegion !== undefined && requestedRegion !== "" && parseRegion(requestedRegion) === undefined) {
      problem ??= new UncoilError("bad_region", `The region ${JSON.stringify(requestedRegion)} is not one Uncoil offers, so nothing will be recorded.`, 'Use region: "eu" or "us" (or set UNCOIL_REGION to one of them).');
    }
    const configuredRegion = parseRegion(requestedRegion) ?? keyRegion ?? "eu";
    const rawHost = (config.host?.trim() || readEnv('UNCOIL_HOST')?.trim() || UNCOIL_REGION_HOSTS[configuredRegion]);
    this.host = rawHost.slice(0, trailingEnd(rawHost, '/'));
    const selectedHostRegion = regionOfHost(this.host, UNCOIL_REGION_HOSTS);
    if (keyRegion && selectedHostRegion && keyRegion !== selectedHostRegion) {
      problem ??= new UncoilError("region_mismatch", `Uncoil API key region mismatch: this key belongs to ${keyRegion.toUpperCase()}, but the client is configured for ${selectedHostRegion.toUpperCase()}, so nothing will be recorded.`, `Set region: "${keyRegion}" (or UNCOIL_REGION=${keyRegion}), or create a key in the ${selectedHostRegion.toUpperCase()} region.`);
    }
    this.projectId = config.projectId?.trim() || (readEnv('UNCOIL_PROJECT_ID') ?? '').trim() || undefined;
    this.release = resolveRelease(config.release);
    this.environment = config.environment?.trim() || readEnv('UNCOIL_ENVIRONMENT')?.trim() || undefined;
    this.deploymentId = config.deploymentId;
    this.sessionId = config.sessionId;
    this.endUserId = config.endUserId;
    this.tags = config.tags;
    this.defaultMetadata = config.metadata;
    this.failureLinks = config.failureLinks ?? (readEnv('NODE_ENV') !== 'production' && this.environment?.toLowerCase() !== 'production');
    let validHost = false;
    try { validHost = ['http:', 'https:'].includes(new URL(this.host).protocol); } catch { /* handled below */ }
    if (!validHost) {
      problem ??= new UncoilError("bad_host", `The host "${this.host}" is not a valid web address, so nothing will be recorded.`, 'Use a full address such as "https://eu.cloud.uncoil.dev", or drop the host option and use region: "eu" or "us".');
      this.host = UNCOIL_REGION_HOSTS[configuredRegion];
    }
    if (problem && enabled) {
      this.setupError = problem;
      this.apiKey = '';
      this.report(problem);
    }
    const { protocol, hostname } = new URL(this.host);
    if (enabled && protocol === 'http:' && !['localhost', '127.0.0.1', '[::1]', '::1'].includes(hostname)) {
      this.report(new UncoilError("insecure_host", `The host "${this.host}" uses http, so your API key is sent unencrypted.`, 'Use an https:// address. Plain http is only safe for local development on localhost.'));
    }
    this.ingestUrl = `${this.host}/api/ingest`;
    this.checkCostUrl = `${this.host}/api/orchestration/check-cost`;
    this.spool = Spool.create(this.apiKey, config.spool);
    this.canTurnOnSpool = !this.spool && config.spool === undefined && !readEnv("UNCOIL_SPOOL")?.trim() && nodeModules() !== null;
    this.notesRuns = !!this.apiKey && !notesAreOff(config.spool);
    if (this.notesRuns) noteStart();
    if (this.spool) {
      const spool = this.spool;
      queueMicrotask(() => {
        try {
          const { spans, release } = spool.takeAbandoned();
          if (spans.length) this.log(`sending ${spans.length} spans left on disk by an earlier run`);
          // send() writes each span to this client's spool first, so the old files can go once the loop ends.
          for (const saved of spans) this.send(this.allowed(saved as unknown as SpanData & { spanId: string }, true));
          release();
        } catch {
          // Replay is best effort and must never throw into the app.
        }
      });
    }
  }

  /** Text cleaned of secrets, passed through the caller's own redaction and then cut to size, so no half of a secret is left at a cut. `cleaned` text only gets the redaction. */
  private mask(value: unknown, cleaned = false, startOnly = false): string {
    if (cleaned && typeof value === 'string') return this.redact(value);
    const text = textOf(value);
    const clean = (part: string) => this.redact(hideSecrets(part));
    // A rule of the app can depend on the whole text, so that one gets it uncut.
    if (this.hasOwnRules) return startOnly ? clean(text).slice(0, MAX_PAYLOAD_CHARS) : cutText(clean(text), MAX_PAYLOAD_CHARS);
    return startOnly ? cleanStart(text, clean, MAX_PAYLOAD_CHARS) : cleanAndCut(text, clean);
  }

  private redact(text: string): string {
    const masked = this.redactor && text ? this.redactor(text) : text;
    if (typeof masked !== 'string') {
      // An async function: its promise is not used, and nobody else would handle its rejection, which ends the process.
      Promise.resolve(masked).catch(() => {});
      throw new TypeError("redact did not return a string");
    }
    return masked;
  }

  private reportRedactFailed(error: unknown, what: "span" | "feedback") {
    this.report(new UncoilError("redact_failed", `The redact function threw ${error instanceof Error ? error.name : 'an error'}, so this ${what} was sent without its content.`, "Fix the function passed as redact: { fn }; it must accept a string and return a string."));
  }

  /** Read at every step and not once, so that `init({ captureContent: false })` also reaches the clients that exist already. */
  private get captureContent(): boolean {
    return this.contentAllowed && !contentOffForApp();
  }

  private set captureContent(allowed: boolean) {
    this.contentAllowed = allowed;
  }

  /** @internal */
  get captureAllText(): boolean {
    return this.captureContent && this.allTextAllowed;
  }

  /**
   * The step as the settings in force allow it to be sent. New steps go through here, and so do `saved` ones, which an earlier
   * run left on disk: that run may have had other settings. Their text was cleaned and cut to size then.
   */
  private allowed<T extends SpanData>(span: T, saved = false): T {
    if (!this.captureContent) return stripSpanContent(span);
    const mask = (value: unknown) => this.mask(value, saved);
    try {
      const scan = extractImages(span.input, { keep: this.captureImages });
      const given = Array.isArray(span.attachments) ? span.attachments : [];
      const attachments = [...(this.captureImages ? given : given.map(withoutImageData)), ...scan.images];
      const toolCalls = span.metadata?.toolCalls;
      return {
        ...span,
        ...(attachments.length ? { attachments } : {}),
        // Written by the model, like the output, so they are cleaned like it. A long list was saved as one text.
        ...(toolCalls ? { metadata: { ...span.metadata, toolCalls: Array.isArray(toolCalls) ? mapToolArguments(toolCalls, mask) : mask(toolCalls) } } : {}),
        input: mask(scan.value),
        output: mask(span.output),
        errorMessage: span.errorMessage === undefined ? undefined : mask(span.errorMessage),
        // The lines nearest to the failure come first.
        stackTrace: span.stackTrace === undefined ? undefined : this.mask(span.stackTrace, saved, true).slice(0, MAX_PAYLOAD_CHARS),
      };
    } catch (error) {
      // A failing redaction hook must not break the caller's agent or let unredacted text through.
      this.reportRedactFailed(error, "span");
      return stripSpanContent(span);
    }
  }

  /** One line to the console when `debug` is on; never prints span content. */
  private log(message: string) {
    if (this.debug) warn(`Uncoil debug: ${message}`);
  }

  /** Ingest rejects a span with more than 20 tags or a tag over 64 characters, so trim them here and say so once. */
  private limitTags(tags: string[] | undefined) {
    if (!Array.isArray(tags) || (tags.length <= MAX_TAGS && tags.every((tag) => typeof tag !== "string" || tag.length <= MAX_TAG_LENGTH))) return tags;
    this.report(new UncoilError("bad_tags", `Some tags were over Uncoil's limits (${MAX_TAGS} tags of up to ${MAX_TAG_LENGTH} characters), so only the first ${MAX_TAGS} are sent and longer ones are cut.`, "Use fewer, shorter tags; put longer values in metadata instead."));
    return tags.slice(0, MAX_TAGS).map((tag) => (typeof tag === "string" ? tag.slice(0, MAX_TAG_LENGTH) : tag));
  }

  /** Tell the app about a problem once per kind: through `onError` if given, otherwise as a console warning. */
  report(error: UncoilError, force = false) {
    if (!force && this.warned.has(error.code)) return;
    this.warned.add(error.code);
    if (this.onError) {
      try { ignoreRejection(this.onError(error)); } catch { /* a faulty handler must never break the app */ }
    } else warn(`Uncoil Warning: ${error.message}`);
  }

  /** Prints where a run failed, with a link to it when the project is known. Internal: called by root steps. */
  announceFailedRun(runId: string, stepName: string) {
    if (!this.failureLinks || !this.apiKey) return;
    const project = this.projectId;
    const where = project ? ` -> ${this.host}/dashboard/${encodeURIComponent(project)}/tracing/${encodeURIComponent(runId)}` : ` (run ${runId})`;
    warn(`Uncoil: run failed at step "${stepName}"${where}`);
  }

  /** Prints the link to a finished run in an interactive terminal. Off in production, without a project id, and when UNCOIL_RUN_LINKS is 0, false, no or off. Internal: called by root steps. */
  announceFinishedRun(runId: string) {
    if (!this.failureLinks || !this.apiKey || !this.projectId) return;
    if (typeof process === 'undefined' || !process.stderr?.isTTY || /^(0|false|no|off)$/i.test((readEnv('UNCOIL_RUN_LINKS') ?? '').trim())) return;
    warn(`Uncoil: run done -> ${this.host}/dashboard/${encodeURIComponent(this.projectId)}/tracing/${encodeURIComponent(runId)}`);
  }

  /** True when this span should be dropped by sampling. */
  private sampledOut(runId: string, data: SpanData) {
    if (this.sampleRate >= 1) return false;
    // A failed try of orchestrate() is not kept on its own: the call may still succeed, and nothing would say so.
    const recoverable = data.spanType === "llm_call" && Boolean(data.metadata?.orchestrationError);
    if (this.keepErrors && (data.errorType || data.errorMessage) && !recoverable) return false;
    return sampleBucket(runId) >= this.sampleRate;
  }

  /** A 429 with a plan or daily limit code means the project ran out of spans, which a lower sampleRate does not fix. */
  private async reportPlanLimit(response: Response) {
    const body = await response.json().catch(() => null) as { code?: string; limit?: number; retryAfterSeconds?: number; upgradeUrl?: string } | null;
    if (body?.code !== "plan_limit_reached" && body?.code !== "daily_limit_reached") return false;
    const period = body.code === "daily_limit_reached" ? "daily" : "monthly";
    const limit = typeof body.limit === "number" ? ` of ${body.limit.toLocaleString("en-US")} spans` : "";
    const resets = typeof body.retryAfterSeconds === "number" ? `from ${new Date(Date.now() + body.retryAfterSeconds * 1000).toISOString().slice(0, 16).replace("T", " ")} UTC` : `when the ${period === "daily" ? "day" : "month"} resets`;
    const upgradeUrl = body.upgradeUrl || "https://www.uncoil.dev/pricing";
    this.report(new UncoilError(body.code, `This project reached its ${period} plan limit${limit}, so new spans are not saved (429).`, `Data is saved again ${resets}. To keep recording now, upgrade the plan: ${upgradeUrl}`, 429));
    return true;
  }

  /** Spans are dropped without a request until this time, after a 429 that said the plan is used up. */
  private planUsedUpUntil = 0;
  /** Spans wait until this time, after a 429 that said too many arrived this minute, or while Uncoil is unreachable. */
  private pausedUntil = 0;
  /** Requests that may be open at once: fewer after such a pause, growing again while spans are taken. */
  private maxOpen = MAX_OPEN_REQUESTS;
  private takenSinceGrowth = 0;
  private wakeTimer: ReturnType<typeof setTimeout> | undefined;
  /** Tries in a row that found Uncoil unreachable; 0 while it answers. */
  private outageTries = 0;
  /** When Uncoil was first unreachable since it last answered, and for which span last. */
  private failingSince: number | undefined;
  private lastFailed: WaitingSpan | undefined;
  /** Shared by all clients of this address, so that they do not find out one after the other that it gives no answer. */
  private get hangs() { return addressOf(this.ingestUrl).hangs; }
  private set hangs(hangs: boolean) { addressOf(this.ingestUrl).hangs = hangs; }
  private acceptedSpans = 0;
  private pendingChars = 0;
  private droppedSpans = 0;
  private waiting: WaitingSpan[] = [];
  private openRequests = 0;
  private openRequestsByRun = new Map<string, number>();

  /** Reports what went wrong. Resolves to true when the span was refused only because too many arrived this minute, so it should be sent again. */
  private async checkIngestResponse(response: Response): Promise<boolean> {
    if (response.ok) {
      if (this.maxOpen < MAX_OPEN_REQUESTS && ++this.takenSinceGrowth >= SPANS_TAKEN_PER_EXTRA_REQUEST) {
        this.maxOpen++;
        this.takenSinceGrowth = 0;
      }
      return false;
    }
    const status = response.status;
    if (status === 429) {
      // Every rejected request counts toward pausing the key, so wait out Retry-After instead of sending more.
      const header = response.headers.get("Retry-After")?.trim();
      let retryAfter = header ? Number(header) : NaN;
      if (header && Number.isNaN(retryAfter)) retryAfter = (Date.parse(header) - Date.now()) / 1000;
      const pauseMs = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 0;
      if (await this.reportPlanLimit(response.clone())) {
        this.planUsedUpUntil = clock() + Math.min(pauseMs, 3_600_000);
        return false;
      }
      this.pausedUntil = clock() + Math.min(pauseMs || 1000, MAX_RATE_LIMIT_PAUSE_MS);
      const limit = Number(response.headers.get("X-RateLimit-Limit") || NaN);
      this.maxOpen = limit < SMALL_LIMIT_PER_MINUTE ? 1 : MAX_OPEN_REQUESTS_NEAR_LIMIT;
      this.takenSinceGrowth = 0;
    }
    // 4xx bodies carry `{ error }` saying what was wrong with the span; show it so the fix is obvious.
    // Read a clone so later handlers can still read the body.
    const body: { error?: unknown; code?: unknown } | undefined = status >= 400 && status < 500
      ? await response.clone().json().catch(() => undefined)
      : undefined;
    const reason = typeof body?.error === "string" && body.error ? `: ${body.error}` : "";
    // The ingest route pauses a key after repeated rate-limit errors and says so with code "key_paused".
    if (status === 403 && body?.code === "key_paused") this.report(new UncoilError("key_paused", "This API key was paused after repeated rate-limit errors (403).", "Turn it back on, or make a new key, on the API keys page of your dashboard.", status));
    else if (status === 401) this.report(new UncoilError("bad_key", "Uncoil rejected the API key (401).", "The key is wrong, was revoked, or belongs to another region. Check UNCOIL_API_KEY and UNCOIL_REGION.", status));
    else if (status === 402) this.report(new UncoilError("plan_limit", "Your Uncoil plan's limit has been reached, so new spans are not being recorded (402).", "Check usage on the billing page and upgrade your plan, or wait for the limit to reset.", status));
    else if (status === 403) this.report(new UncoilError("forbidden", `This API key is not allowed to send data (403${reason}).`, "Check that the key belongs to the project you expect and has not been disabled.", status));
    else if (status === 413) this.report(new UncoilError("payload_too_large", "Uncoil did not accept a span because it was too large (413).", "Shorten very large inputs or outputs, or set captureContent: false to send only metadata.", status));
    else if (status === 429) this.report(new UncoilError("rate_limited", "This project reached its spans per minute limit (429), so Uncoil is getting the rest more slowly.", "Waiting spans are sent again when the minute is over. To stay under the limit, lower the volume with sampleRate (for example 0.2) or upgrade your plan.", status));
    else if (status !== statusOf(response)) this.report(new UncoilError("network", `${this.host} answered with a 404 page that is not from Uncoil.`, `Check the host setting. Your app keeps running. ${this.outageFate()}`, status));
    else if (status >= 500) this.report(new UncoilError("server_error", `Uncoil had a problem on its side (${status}).`, isOutageStatus(status) ? `Your app keeps running. ${this.outageFate()}` : "Your app is not affected; data from this moment may be missing. Check the status page if it keeps happening.", status));
    else this.report(new UncoilError("rejected", `Uncoil did not accept a span (${status}${reason}).`, "Update the SDK to the latest version; if it still happens, contact support.", status));
    return status === 429;
  }

  /**
   * Sends one step. Outside any run, and without a `runId`, it becomes a run of its own that is closed right away, like a wrapped
   * provider call. Otherwise all such steps would pile up in one run that never ends.
   */
  async ingest(data: SpanData): Promise<void> {
    // Callers do not wait for this, so an error in here would end the process as an unhandled rejection.
    try { await this.record(data); } catch (error) { this.log(`dropped a span that could not be read: ${errorText(readableError(error))}`); }
  }

  private async record(data: SpanData): Promise<void> {
    if (!this.apiKey || isUnrecorded()) return;
    if (!data.runId && currentRunId() === 'unknown') return this.ingestAlone(data);
    if (clock() < this.planUsedUpUntil) { this.log(`dropped span "${data.toolName ?? data.spanType}": the plan's spans are used up`); return; }

    const context = activeStep();
    const spanId = data.spanId || createId();
    // A span recorded under another run id never hangs from the active step, so the tree does not link across runs.
    const sameRun = !data.runId || data.runId === context?.runId;
    const outer = outerRun(data.runId);
    const run = outer ? fillGaps(outer.fields, this.runFields()) : this.runFields();
    // `uncoil rerun` reads the steps of the agent it runs, all of them. A global, because the agent can load another copy of this package.
    const rerun = (globalThis as { __uncoilRerun?: { of?: string; steps: SpanData[] } }).__uncoilRerun;
    if (!rerun && (outer?.client ?? this).sampledOut(data.runId || currentRunId(), data)) { this.log(`dropped span "${data.toolName ?? data.spanType}": run not kept by sampling (sampleRate ${this.sampleRate})`); return; }
    const parentSpanId = data.parentSpanId || (sameRun && context?.spanId && context.spanId !== spanId ? context.spanId : undefined);
    // JSON turns NaN and Infinity into null, which ingest refuses together with the whole step. Send the step without a cost instead.
    const badCost = data.costUsd !== undefined && !isUsableNumber(data.costUsd);
    if (badCost) this.report(new UncoilError("bad_number", `A step had costUsd=${String(data.costUsd)}, so it was sent with its cost marked unknown.`, "Check the cost function: it must return a finite number of at least 0. A missing price or token count often turns into NaN."));
    const metadata: Record<string, unknown> = { ...this.defaultMetadata, ...(data.metadata && typeof data.metadata === 'object' ? data.metadata : {}), ...(badCost ? { costUnknown: true } : {}) };
    const span = this.allowed({
      ...data,
      spanId,
      runId: data.runId || currentRunId(),
      traceName: data.traceName ?? context?.traceName,
      parentSpanId,
      createdAt: data.createdAt || new Date().toISOString(),
      ...(badCost ? { costUsd: undefined } : {}),
      ...(data.latencyMs !== undefined && !isUsableNumber(data.latencyMs) ? { latencyMs: data.latencyMs < 0 ? 0 : undefined } : {}),
      metadata,
      release: data.release ?? run.release,
      environment: data.environment ?? run.environment,
      deploymentId: data.deploymentId ?? data.metadata?.deploymentId ?? run.deploymentId,
      sessionId: data.sessionId ?? run.sessionId,
      endUserId: data.endUserId ?? run.endUserId,
      tags: this.limitTags(data.tags ?? this.tags ?? run.tags),
    });
    if (this.notesRuns) rememberRun(span.runId);
    // Cut to size last: a long list of tool calls becomes one text here, and its arguments could not be left out any more.
    const sent = { ...span, metadata: capMetadata(span.metadata ?? {}) };
    if (rerun) {
      rerun.steps.push(sent);
      if (!sent.parentSpanId && rerun.of) sent.metadata = { ...sent.metadata, rerunOf: rerun.of };
    }
    this.send(sent);
  }

  private async ingestAlone(data: SpanData) {
    // The pieces of one stream share their step id, so that id keeps them in one run. The final piece closes it.
    const streamId = data.isStreamChunk ? data.spanId : undefined;
    const own = { ...data, runId: streamId || createId() };
    // This step ends its run itself.
    if (!streamId && !data.parentSpanId && (data.spanType === 'run_end' || data.spanType === 'error')) return this.ingest(own);
    const rootId = data.parentSpanId || (streamId ? `root-${streamId}`.slice(0, 200) : createId());
    const name = data.traceName ?? data.toolName ?? data.modelId ?? data.spanType;
    if (streamId && !data.streamFinal) return this.ingest({ ...own, parentSpanId: rootId, traceName: name });
    // Started together, so a flush() right after an unawaited call waits for both.
    await Promise.all([
      this.ingest({ ...own, parentSpanId: rootId, traceName: name }),
      this.ingest({
        ...own, spanId: rootId, parentSpanId: undefined, spanType: data.errorType || data.errorMessage ? 'error' : 'run_end', toolName: name, traceName: name,
        costUsd: 0, inputTokens: 0, outputTokens: 0, promptVersionId: undefined, isStreamChunk: undefined, streamSequence: undefined, streamFinal: undefined, metadata: { implicitRoot: true },
      }),
    ]);
  }

  /** What happens to spans that could not be sent, and how to keep them when the app has not decided about that itself. */
  private unsentFate(which: string) {
    if (this.spool?.keepsSpans) return `${which} are kept on disk and sent at the next start.`;
    return `${which} are dropped.${this.canTurnOnSpool ? " To keep unsent spans on this machine and send them at the next start, set UNCOIL_SPOOL=on. The files can hold prompts and answers." : ""}`;
  }

  private outageFate() {
    return `Uncoil is tried again for up to ${MAX_OUTAGE_WAIT_MS / 60_000} minutes; ${this.unsentFate("spans not sent by then, or before the program ends,")}`;
  }

  private send(span: SpanData & { spanId: string }) {
    let body: string;
    try { body = JSON.stringify(span, safeReplacer(true)); } catch { return; } // telemetry must never throw into the app
    this.spool?.write(span.spanId, body);
    const endsRun = !span.parentSpanId && (span.spanType === "run_end" || span.spanType === "error");
    if (this.pending.size >= MAX_IN_FLIGHT_SPANS + (endsRun ? MAX_EXTRA_RUN_ENDS : 0) || ((this.failingSince !== undefined || this.pending.size >= MAX_SPANS_OF_ANY_SIZE) && this.pendingChars + body.length > MAX_WAITING_CHARS + (endsRun ? MAX_EXTRA_RUN_END_CHARS : 0))) {
      this.droppedSpans++;
      this.log(`dropped span "${span.toolName ?? span.spanType}": ${this.pending.size} sends already in flight`);
      this.report(new UncoilError("queue_full", `${this.pending.size} spans are still waiting to be sent to Uncoil.`, `Uncoil is slow or unreachable, or your app recorded very many steps in a short time. Your app keeps running; until sends finish, ${this.unsentFate("new spans")}`));
      return;
    }

    const settle = signals.register(signals.scope(this.host, this.projectId, this.apiKey, span.runId ?? ""), span.spanId, endsRun);
    const unsent: UnsentSpan = { url: this.ingestUrl, apiKey: this.apiKey, body, spanId: span.spanId, spool: this.spool, heldUntil: () => (this.outageTries > 0 ? 0 : this.pausedUntil) };
    if (this.flushOnExit) unsentSpans.add(unsent);
    let finish = () => {};
    const send = new Promise<void>((resolve) => { finish = resolve; });
    this.pending.add(send);
    this.pendingChars += body.length;
    this.pendingAll.add(send);
    pendingSends.add(send);
    heldUntil.set(send, (waitsForNextTry) => this.sendsHeldUntil(waitsForNextTry));
    this.waiting.push({
      body, spanId: span.spanId, runId: span.runId ?? "", name: String(span.toolName ?? span.spanType), refusals: 0, queuedAt: clock(), failuresWhileUp: 0, acceptedAtStart: 0, failures: 0, notBefore: 0,
      done: (accepted) => {
        settle(accepted);
        unsentSpans.delete(unsent);
        this.pending.delete(send);
        this.pendingChars -= body.length;
        this.pendingAll.delete(send);
        pendingSends.delete(send);
        if (this.pending.size === 0) {
          this.spool?.compact();
          this.reportDropped();
        }
        finish();
      },
    });
    this.sendWaiting();
  }

  /** The warning about a full queue comes at the first span that is dropped. How many it were is known once the queue is empty. Said once. */
  private reportDropped() {
    if (this.droppedSpans === 0 || this.warned.has("queue_full_count")) return;
    this.warned.add("queue_full_count");
    const dropped = `${this.droppedSpans} ${this.droppedSpans === 1 ? "span was" : "spans were"}`;
    this.report(new UncoilError("queue_full", `${dropped} not sent, because too many were waiting.`, this.spool?.keepsSpans ? "They are kept on disk and sent at the next start." : "To record fewer runs, lower sampleRate."), true);
  }

  private sendsHeldUntil(waitsForNextTry: boolean) {
    if (this.waiting.length === 0 || this.openRequests > 0) return 0;
    const now = clock();
    const nextTry = Math.max(this.pausedUntil, Math.min(...this.waiting.map((span) => span.notBefore)));
    if (this.mayHangAgain(now) && (finishedAt !== undefined || !waitsForNextTry)) return Infinity;
    // A pause Uncoil asked for ends at a known time, and what waits is then taken.
    if (nextTry <= now || (this.outageTries === 0 && this.pausedUntil > now)) return nextTry;
    // Uncoil was unreachable for these. A finished script does not stay for a try that is far off or could hang again, and
    // flush(Infinity) does not hang on a blocked network.
    if (!waitsForNextTry || now - (this.failingSince ?? now) > OUTAGE_FLUSH_WAIT_MS) return Infinity;
    if (finishedAt !== undefined && (this.hangs || nextTry > finishedAt + OUTAGE_EXIT_WAIT_MS)) return Infinity;
    return nextTry;
  }

  /** While requests run out of time, a new one starts only when no other is open and after a quiet moment. Otherwise they would overlap and keep a finished script running. */
  private mayHangAgain(now: number) {
    return this.hangs && lastAcceptedAt <= lastTimeoutAt && (openInProcess > 0 || now < lastTimeoutAt + QUIET_AFTER_TIMEOUT_MS);
  }

  private wakeAt(time: number) {
    clearTimeout(this.wakeTimer);
    this.wakeTimer = setTimeout(() => this.sendWaiting(), time - clock());
    // The timer alone does not keep a finished script running for up to a minute.
    (this.wakeTimer as { unref?: () => void }).unref?.();
  }

  /** Uncoil could not be reached: hold all sends back for a while, longer each time. Requests that failed together count once. */
  private pauseForOutage(span: WaitingSpan, retryAfter: number, mayBeTheSpan: boolean) {
    const now = clock();
    this.failingSince ??= now;
    const another = this.lastFailed !== undefined && this.lastFailed !== span;
    this.lastFailed = span;
    // When others got through meanwhile, or none but this one failed yet, it may be about this span, so only that one is held back.
    if (now < this.pausedUntil || this.acceptedSpans > span.acceptedAtStart || (mayBeTheSpan && !another && this.outageTries === 0)) return;
    const pause = Math.min(FIRST_OUTAGE_PAUSE_MS * 2 ** this.outageTries++, MAX_OUTAGE_PAUSE_MS);
    // The random part keeps many apps from coming back at the same moment.
    this.pausedUntil = now + Math.max(pause * (1 + Math.random() / 4), retryAfter);
  }

  /** Whether a span that found Uncoil unreachable is kept for another try. Also gives up on waiting spans that are too old. */
  private keepForOutage(span: WaitingSpan): boolean {
    if (span.acceptedAtFailure !== undefined && this.acceptedSpans > span.acceptedAtFailure) span.failuresWhileUp++;
    span.acceptedAtFailure = this.acceptedSpans;
    if (this.outageTries === 0) span.notBefore = clock() + Math.min(FIRST_OUTAGE_PAUSE_MS * 2 ** span.failures++, MAX_OUTAGE_PAUSE_MS);
    const oldest = clock() - MAX_OUTAGE_WAIT_MS;
    const tooOld = this.waiting.filter((other) => other.queuedAt < oldest);
    if (tooOld.length > 0) this.waiting = this.waiting.filter((other) => other.queuedAt >= oldest);
    for (const other of tooOld) other.done(false);
    if (tooOld.length > 0 || span.queuedAt < oldest) this.report(new UncoilError("outage", `Uncoil could not be reached for ${MAX_OUTAGE_WAIT_MS / 60_000} minutes.`, `Your app keeps running, and new spans are still tried. ${this.unsentFate("Older ones")}`));
    return span.queuedAt >= oldest && span.failuresWhileUp < MAX_FAILURES_WHILE_UP;
  }

  /** Starts as many waiting spans as may be open at once, oldest first. During a pause it only sets a timer for the end of it. */
  private readonly wake = () => this.sendWaiting();
  private sendWaiting() {
    const now = clock();
    if (now < this.planUsedUpUntil) {
      // Uncoil refuses all of them until the plan resets; with `spool` on they stay on disk for a later start.
      for (const span of this.waiting.splice(0)) span.done(false);
      return;
    }
    if (now < this.pausedUntil) {
      if (this.openRequests === 0) for (const listener of [...pauseListeners]) listener();
      this.wakeAt(this.pausedUntil);
      return;
    }
    if (this.waiting.length > 0 && this.mayHangAgain(now)) {
      if (this.openRequests === 0) for (const listener of [...pauseListeners]) listener();
      this.wakeAt(now + TIMEOUT_RECHECK_MS);
      return;
    }
    // Waits for the last answers of the try before, so a finished script is not kept running by one slow request after another.
    if (this.outageTries > 0 && this.openRequests > 0) return;
    const address = addressOf(this.ingestUrl);
    const isSlow = isSlowAnswer(address);
    const ahead = address.lastTry === "failed quickly" ? address.tries : address.requests;
    if (address.lastTry !== "answered" && ahead > 0 && !isSlow) {
      if (this.waiting.length === 0) return;
      address.waiting.add(this.wake);
      const left = address.askedAt + SLOW_NAME_MS - now;
      this.wakeAt(now + (left > 0 && left < SLOW_NAME_MS ? left : SLOW_NAME_MS));
      return;
    }
    const maxOpen = this.outageTries === 0 && (address.lastTry === "answered" || isSlow) ? this.maxOpen : 1;
    for (let i = 0; i < this.waiting.length && this.openRequests < maxOpen;) {
      const open = this.openRequestsByRun.get(this.waiting[i].runId) ?? 0;
      if (open >= MAX_OPEN_REQUESTS_PER_RUN || this.waiting[i].notBefore > now) { i++; continue; }
      const [span] = this.waiting.splice(i, 1);
      this.openRequests++;
      openInProcess++;
      address.requests++;
      span.acceptedAtStart = this.acceptedSpans;
      this.openRequestsByRun.set(span.runId, open + 1);
      void this.post(span).catch(() => "done" as const).then((result) => {
        this.openRequests--;
        openInProcess--;
        address.requests--;
        const left = (this.openRequestsByRun.get(span.runId) ?? 1) - 1;
        if (left > 0) this.openRequestsByRun.set(span.runId, left);
        else this.openRequestsByRun.delete(span.runId);
        const again = result === "refused" ? ++span.refusals <= MAX_RATE_LIMIT_RETRIES : result === "unreachable" && this.keepForOutage(span);
        // One that found Uncoil unreachable goes to the back, so a few that always fail do not take every try.
        if (again && result === "refused") this.waiting.unshift(span);
        else if (again) this.waiting.push(span);
        else span.done(span.accepted === true);
        this.sendWaiting();
        wakeAll(address);
      });
    }
    if (this.openRequests === 0 && this.waiting.length > 0) {
      this.wakeAt(Math.min(...this.waiting.map((span) => span.notBefore)));
      for (const listener of [...pauseListeners]) listener();
    }
  }

  /** Sends one span. "refused" (too many this minute) and "unreachable" mean it should be sent again after a pause. */
  private async post(span: WaitingSpan): Promise<"done" | "refused" | "unreachable"> {
    this.log(`sending span "${span.name}" to ${this.ingestUrl} (${this.openRequests} in flight)`);
    const address = addressOf(this.ingestUrl);
    const doFetch = async () => {
      if (address.tries++ === 0) address.askedAt = clock();
      const start = clock();
      let isAnswered = false;
      try {
        const response = await unrecordedRequest(() => fetch(this.ingestUrl, {
          method: 'POST',
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
          headers: {
            'Authorization': `Bearer ${this.apiKey}`,
            'Content-Type': 'application/json',
          },
          body: span.body,
        }));
        isAnswered = true;
        return response;
      } finally {
        if (--address.tries === 0) address.askedAt = Infinity;
        address.lastTry = isAnswered ? "answered" : clock() - start < SLOW_NAME_MS ? "failed quickly" : "failed slowly";
        if (address.lastTry !== "failed slowly") wakeAll(address);
      }
    };
    try {
      // A dropped connection (reset, DNS blip) is retried once; a timeout is not, so a hung host cannot hold a span for two full timeouts.
      let response = await doFetch().catch(async (err) => {
        if (err?.name === "TimeoutError" || err?.name === "AbortError" || this.outageTries > 0) throw err;
        await sleep(1000);
        // One at a time here too. When the one ahead takes long, this span waits with the others.
        for (const until = clock() + SLOW_NAME_MS; address.lastTry !== "answered" && address.tries > 0 && !isSlowAnswer(address);) {
          if (clock() > until) throw err;
          await sleep(10);
        }
        return doFetch();
      });
      // Most of these are over in a moment, so try once more after Retry-After (at most 5s) before holding everything back.
      if (isOutageStatus(statusOf(response)) && this.outageTries === 0) {
        await sleep(retryAfterMs(response.headers.get("Retry-After")));
        response = await doFetch();
      }
      this.log(`ingest responded with status ${response.status}`);
      const status = statusOf(response);
      // After a final answer the span leaves the disk copy; the others are tried again on the next start.
      if (isFinalStatus(status)) this.spool?.done(span.spanId);
      span.accepted = response.ok;
      if (isOutageStatus(status)) {
        this.hangs = false;
        this.pauseForOutage(span, retryAfterMs(response.headers.get("Retry-After")), true);
      } else {
        if (this.outageTries > 0) this.outageTries = this.pausedUntil = 0;
        this.failingSince = this.lastFailed = undefined;
      }
      if (response.ok) {
        this.acceptedSpans++;
        lastAcceptedAt = clock();
      }
      const refused = await this.checkIngestResponse(response);
      return isOutageStatus(status) ? "unreachable" : refused ? "refused" : "done";
    } catch (err) {
      this.hangs = (err as Error)?.name === "TimeoutError";
      if (this.hangs) lastTimeoutAt = clock();
      this.pauseForOutage(span, 0, this.hangs);
      this.report(new UncoilError("network", `Could not reach Uncoil (${(err as Error)?.message ?? err}).`, `Check your internet connection and the host setting. Your app keeps running. ${this.outageFate()}`));
      return "unreachable";
    }
  }

  /**
   * Wait until the spans this client has sent have finished sending.
   * Resolves to false if sends are still in flight after `timeoutMs`, or at once when Uncoil asked for a longer pause than that. While Uncoil is unreachable, only a timeout over 10 seconds waits for the next try, for up to a minute.
   */
  flush(timeoutMs = 10_000): Promise<boolean> {
    flushCalls++;
    return waitFor(this.pendingAll, timeoutMs);
  }

  /** Resolve a prompt version labeled for an environment without redeploying application code. */
  async getPrompt(name: string, environment = "production", options: PromptResolutionOptions = {}): Promise<PromptResolution> {
    if (this.setupError) {
      if (options.fallback) return options.fallback;
      throw this.setupError;
    }
    if (!this.apiKey) throw new UncoilError("missing_key", "An Uncoil API key is required to resolve prompts.", "Set UNCOIL_API_KEY or pass apiKey to UncoilClient.");
    const key = `${name}:${environment}`;
    const cached = this.promptCache.get(key);
    if (cached && cached.expiresAt > Date.now()) return cached.value;
    try {
      const response = await unrecordedRequest(() => fetch(`${this.host}/api/prompts/${encodeURIComponent(name)}?environment=${encodeURIComponent(environment)}`, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS), headers: { Authorization: `Bearer ${this.apiKey}` } }));
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw promptError(name, environment, response.status, data?.error);
      // A proxy or a sign-in page can answer 200 as well.
      if (typeof data?.version?.content !== "string") throw new UncoilError("prompt_failed", `The answer for prompt "${name}" holds no prompt.`, "Check the host setting, or try again in a moment.", response.status);
      const value = data as PromptResolution;
      this.promptCache.set(key, { value, expiresAt: Date.now() + (options.cacheTtlMs ?? 60_000) });
      return value;
    } catch (error) {
      if (cached) return cached.value;
      if (options.fallback) return options.fallback;
      throw error;
    }
  }

  /** True when the value can be sent as is; a NaN or infinite number would reach the server as null, so it is reported once and dropped. */
  private validScoreValue(value: boolean | number | string): boolean {
    if (typeof value !== 'number' || Number.isFinite(value)) return true;
    this.report(new UncoilError("bad_score_value", `A feedback or score value of ${value} cannot be sent.`, "Pass a finite number, boolean or string. This value is dropped."));
    return false;
  }

  /** The feedback or score as the settings in force allow it to be sent. */
  private feedbackBody(body: Record<string, unknown>): Record<string, unknown> {
    if (!this.captureContent) return stripFeedbackContent(body);
    try {
      return maskFeedbackContent(body, (text) => this.mask(text));
    } catch (error) {
      this.reportRedactFailed(error, "feedback");
      return stripFeedbackContent(body);
    }
  }

  /** Feedback needs a project id; say so once instead of silently dropping it. */
  private hasProjectForFeedback(projectId?: string) {
    if (projectId || this.projectId) return true;
    this.report(new UncoilError("missing_project_id", "Feedback and scores were not sent because no project id is set.", "Pass { projectId } to the client or set the UNCOIL_PROJECT_ID environment variable. You can copy the project id from your project settings."));
    return false;
  }

  /** The end user and session ids this client stamps on spans; Spend Guard per-user and per-session caps are keyed by them. */
  runFields(): RunFields {
    const { sessionId, endUserId, environment, release, deploymentId, tags } = this;
    return { sessionId, endUserId, environment, release, deploymentId, tags };
  }

  /** Whether both clients send to the same project. A client that sends nothing never matches. */
  sendsWith(other: UncoilClient) {
    return this.apiKey !== '' && this.apiKey === other.apiKey && this.host === other.host
      && (!this.projectId || !other.projectId || this.projectId === other.projectId);
  }

  private sendSignal(kind: "feedback" | "score", body: Record<string, unknown>) {
    const code = `${kind}_failed`;
    const project = body.projectId as string;
    const key = signals.scope(this.host, project, this.apiKey, body.traceId as string);
    const deps = signals.dependencies(key, body.spanId as string | undefined);
    const payload = JSON.stringify(this.feedbackBody(body));
    const scoreKey = kind === "score" ? JSON.stringify([body.spanId, body.name]) : undefined;
    let sending = false;
    const work = signals.signal(key, scoreKey, deps, async (accepted) => {
      sending = true;
      if (!accepted) {
        this.report(new UncoilError(code, `Could not record ${kind} because its trace or span was not accepted.`, "Check the ingest errors for this run."), true);
        return;
      }
      try {
        const response = await unrecordedRequest(() => fetch(`${this.host}/api/feedback`, {
          method: "POST", signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
          headers: { Authorization: `Bearer ${this.apiKey}`, "Content-Type": "application/json" }, body: payload,
        }));
        if (!response.ok) this.report(new UncoilError(code, `Uncoil rejected the ${kind} (HTTP ${response.status}).`, "Check the key, project and submitted fields.", response.status));
      } catch (error) {
        this.report(new UncoilError(code, `Could not record ${kind} (${error instanceof Error ? error.message : error}).`, "Check your internet connection and the host setting."));
      }
    });
    this.pendingAll.add(work);
    pendingSends.add(work);
    // A score waits for its spans, so a pause that holds them back holds it back too.
    heldUntil.set(work, (waitsForNextTry) => (sending ? 0 : this.sendsHeldUntil(waitsForNextTry)));
    const cleanup = () => {
      this.pendingAll.delete(work);
      pendingSends.delete(work);
      for (const listener of [...pauseListeners]) listener(); // only held spans may be left now
    };
    void work.then(cleanup, cleanup);
  }

  /** Attach end-user feedback to a trace or span. The request is fire-and-forget like span ingestion. */
  feedback(traceId: string, value: boolean | number | string, options: FeedbackOptions = {}) {
    if (!this.validScoreValue(value) || !this.apiKey || !this.hasProjectForFeedback(options.projectId)) return;
    this.sendSignal("feedback", { projectId: options.projectId || this.projectId, traceId, spanId: options.spanId, kind: options.kind || (typeof value === 'number' ? 'star' : typeof value === 'boolean' ? 'thumb' : 'text'), value, reason: options.reason, comment: options.comment, endUserId: options.endUserId, dedupeKey: options.dedupeKey });
  }

  /** Attach a typed score to a trace or span through the feedback API. */
  score(traceId: string, name: string, value: boolean | number | string, options: ScoreOptions = {}) {
    if (!this.validScoreValue(value) || !this.apiKey || !this.hasProjectForFeedback(options.projectId)) return;
    this.sendSignal("score", { projectId: options.projectId || this.projectId, traceId, spanId: options.spanId, kind: 'text', name, value, dataType: options.dataType ?? (typeof value === "number" ? "numeric" : typeof value === "boolean" ? "boolean" : "text"), comment: options.comment });
  }

  /**
   * Whether the Spend Guard kill switch is on for this run, looked up run, then agent, then project.
   * Throws when the answer cannot be read, so a guarded run stops rather than running unchecked.
   */
  async guardHalt(runId: string, agent?: string): Promise<{ halted: boolean; scope?: "run" | "agent" | "project"; reason?: string; maxCostUsd?: number | null }> {
    if (this.disabled) return { halted: false };
    if (this.setupError) throw this.setupError;
    if (!this.apiKey) throw new UncoilError("missing_key", "The kill switch needs an Uncoil API key.", "Set UNCOIL_API_KEY, or turn remoteKillSwitch off.");
    const query = new URLSearchParams({ runId, ...(agent ? { agent } : {}) });
    const response = await unrecordedRequest(() => fetch(`${this.host}/api/guard/halts?${query}`, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS), headers: { Authorization: `Bearer ${this.apiKey}` } }));
    if (!response.ok) throw new UncoilError("kill_switch_failed", `The kill switch check failed (${response.status}).`, "Check the API key and host.", response.status);
    const body = await response.json() as { halted?: unknown; scope?: "run" | "agent" | "project"; reason?: unknown; maxCostUsd?: unknown };
    if (typeof body?.halted !== "boolean") throw new UncoilError("kill_switch_failed", "The kill switch answer was not readable.", "Check the host setting.");
    return { halted: body.halted, scope: body.scope, reason: typeof body.reason === "string" ? body.reason : undefined, maxCostUsd: typeof body.maxCostUsd === "number" ? body.maxCostUsd : null };
  }

  /** The shared cost counters one call belongs to. Same keys as the server, checked in the same order. */
  private costPeriods(runId: string, endUserId?: string) {
    const today = new Date().toISOString().slice(0, 10);
    return {
      ...(endUserId ? { maxCostPerUserPerDay: `user:${endUserId}:day:${today}` } : {}),
      maxCostPerRun: `run:${runId}`,
      maxCostPerDay: `day:${today}`,
    };
  }

  /**
   * Asks whether a cap is already reached, and adds nothing. What this client itself has spent is checked first
   * against the caps in the policy, so they still stop it when Uncoil cannot be reached or an answer is lost.
   */
  private async checkCaps(policy: RuntimePolicy, runId: string, endUserId?: string): Promise<CostDecision> {
    const caps = Object.entries(this.costPeriods(runId, endUserId)).flatMap(([reason, period]) => {
      const ceiling = policy[reason as CapName];
      return typeof ceiling === "number" && ceiling >= 0 && Number.isFinite(ceiling) ? [{ reason, period, ceiling }] : [];
    });
    for (const { reason, period, ceiling } of caps) {
      const currentCost = this.ownSpend.get(period) ?? 0;
      if (currentCost >= ceiling - ROUNDING_USD) return { allowed: false, reason, currentCost, ceiling };
    }
    // Current servers read the counters and ignore the amount. Older ones add it and only refuse what goes past the cap,
    // so a zero would still pass there once the cap is reached.
    return this.postCost({ phase: "check", runId, incrementUsd: ROUNDING_USD, endUserId, ...Object.fromEntries(caps.map(({ reason, ceiling }) => [reason, ceiling])) });
  }

  /** Adds what a finished call cost to this client's own totals and to the counters every server shares. */
  private async recordCost(runId: string, costUsd: number, endUserId?: string) {
    for (const period of Object.values(this.costPeriods(runId, endUserId))) {
      const total = (this.ownSpend.get(period) ?? 0) + costUsd;
      this.ownSpend.delete(period); // Re-adding keeps the periods in use at the end, away from the eviction below.
      this.ownSpend.set(period, total);
      if (this.ownSpend.size > MAX_OWN_SPEND_PERIODS) this.ownSpend.delete(this.ownSpend.keys().next().value as string);
    }
    const decision = await this.postCost({ phase: "record", runId, incrementUsd: costUsd, endUserId });
    if (decision.allowed !== false) return;
    // Only older servers refuse a record: they leave out the call that goes past the project's cap. Filling the
    // counter up to that cap makes the next check stop, on every server that shares it.
    // They add to the user, run and day counters in that order and stop at the first refusal, so the ones before it
    // already have the full cost and are left out here.
    const left = Number(decision.ceiling ?? 0) - Number(decision.currentCost ?? 0) - ROUNDING_USD / 2;
    if (left > 0) await this.postCost({
      phase: "record", runId: decision.reason === "maxCostPerDay" ? createId() : runId, incrementUsd: left,
      endUserId: decision.reason === "maxCostPerUserPerDay" ? endUserId : undefined,
    });
  }

  private async postCost(body: Record<string, unknown>): Promise<CostDecision> {
    this._lastFailOpen = false;
    // Without a key nothing is recorded, so there is no server to ask and no request is made.
    if (!this.apiKey) return { allowed: true, reason: "no_api_key" };
    let failure: string;
    try {
      const res = await unrecordedRequest(() => fetch(this.checkCostUrl, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(COST_CHECK_TIMEOUT_MS),
      }));
      if (res.ok) return await res.json();
      failure = `HTTP ${res.status}`;
    } catch (error) {
      failure = error instanceof Error ? error.message : String(error);
    }
    this._lastFailOpen = true;
    // Two codes, because each is reported once: an early failed check must not hide a cost that is lost later.
    this.report(body.phase === "record"
      ? new UncoilError("cost_record_failed", `Uncoil could not count what a model call cost (${failure}), so the spend your servers share may be too low.`, "This process still counts it toward the caps in your policy, but other servers can go past a cap by the missing amount. This is said once, even if more costs are lost.")
      : new UncoilError("cost_check_failed", `Uncoil could not check spend (${failure}), so model calls go ahead.`, "Until it answers again, only what this process has spent counts toward the caps in your policy."));
    return { allowed: true, reason: "check_failed" };
  }

  async orchestrate<T>(options: OrchestrateOptions<T>): Promise<T> {
    const runId = options.runId || activeStep()?.runId || readEnv('UNCOIL_CURRENT_RUN_ID');
    if (runId) return this.callModels(options, runId);
    // Outside a run this call is the whole run, so it gets a root step that ends it as completed or failed.
    return span("orchestrate", () => this.callModels(options, currentRunId()), { client: this, runId: createId(), root: true, input: options.input });
  }

  private async callModels<T>(options: OrchestrateOptions<T>, runId: string): Promise<T> {
    const { policy, call, model, input, calculateCost } = options;
    const endUserId = options.endUserId ?? outerRun(runId)?.fields.endUserId ?? this.endUserId;
    const allModels = [model, ...policy.fallbackChain.filter((m) => m !== model)];
    // Only a root step has a trace name. Its end says how the run went, so a failed try inside it is an ordinary failed step.
    const context = activeStep();
    const rootEndsRun = context?.runId === runId && context.traceName !== undefined;

    let lastError: unknown = null;
    let aTryFailed = false;

    for (let modelIndex = 0; modelIndex < allModels.length; modelIndex++) {
      const currentModel = allModels[modelIndex];
      const isFallback = modelIndex > 0;
      const fallbackReason = isFallback
        ? lastError
          ? isLatencyAbort(readableError(lastError)) ? "latency_budget" : "provider_error"
          : "cost_ceiling"
        : undefined;

      const maxAttempts = isFallback ? 1 : (policy.retryPolicy.maxAttempts + 1);

      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        const spanId = createId();
        const startTime = Date.now();
        const begun = clock();
        // The server adds the latency to find when a step ended, so it needs the start, not the moment of recording.
        const createdAt = new Date(startTime).toISOString();

        // Server-side cost ceiling enforcement (shared across all instances)
        if (policy.enforcementMode === "enforce") {
          // One server check covers every ceiling in the policy. It adds nothing: the real cost is recorded after the call.
          const userCapApplies = policy.maxCostPerUserPerDay !== undefined && !!endUserId;
          if (policy.maxCostPerRun !== undefined || policy.maxCostPerDay !== undefined || userCapApplies) {
            if (!calculateCost) this.report(new UncoilError("no_cost_function", "This policy has a cost cap, but orchestrate() got no calculateCost, so every call counts as $0 and the cap never stops anything.", "Pass calculateCost: (result, model) => dollars."));
            const check = await this.checkCaps(policy, runId, endUserId);
            const blockedReason = check.allowed ? undefined
              : check.reason === "maxCostPerRun" ? "cost_ceiling"
              : check.reason === "maxCostPerDay" ? "daily_cost_ceiling"
              : check.reason === "maxCostPerUserPerDay" ? "user_cap"
              : undefined;
            if (blockedReason) {
              const error = new CostCeilingError(blockedReason !== "cost_ceiling", check.currentCost, check.ceiling, blockedReason === "user_cap");
              // The cap ends a run whose earlier tries failed and that nothing else will end.
              const endsRun = aTryFailed && !rootEndsRun && modelIndex === allModels.length - 1;
              this.ingest({
                spanId,
                runId,
                spanType: endsRun ? "error" : "llm_call",
                ...(endsRun ? { errorType: error.name, errorMessage: error.message } : {}),
                input,
                output: JSON.stringify({ blocked: true, reason: blockedReason }),
                modelId: currentModel,
                costUsd: 0,
                latencyMs: 0,
                metadata: {
                  orchestrationBlocked: true,
                  orchestrationReason: blockedReason,
                  orchestrationAttempt: attempt,
                  orchestrationModel: currentModel,
                  orchestrationOriginalModel: model,
                  orchestrationServerCost: check.currentCost,
                  orchestrationCeiling: check.ceiling,
                  orchestrationFailOpen: this._lastFailOpen,
                  orchestrationPolicy: JSON.stringify(policy),
                },
              });
              if (modelIndex < allModels.length - 1) {
                lastError = error;
                break;
              }
              throw error;
            }
          }
        }

        // Latency budget enforcement via AbortController
        const controller = new AbortController();
        let latencyTimer: ReturnType<typeof setTimeout> | undefined;

        if (policy.latencyBudgetMs !== undefined && policy.enforcementMode === "enforce") {
          latencyTimer = setTimeout(() => controller.abort(), policy.latencyBudgetMs);
        }

        try {
          const result = await call(currentModel, controller.signal);
          const latencyMs = msSince(begun);
          let costUsd = 0;
          if (calculateCost) {
            // The model already answered, so a cost function that throws must not look like a failed call and run it again.
            try { costUsd = ignoreRejection(calculateCost(result, currentModel)); } catch (error) {
              costUsd = Number.NaN;
              this.report(new UncoilError("bad_number", `calculateCost threw (${error instanceof Error ? error.message : String(error)}) for ${currentModel}, so the step was sent with its cost marked unknown and does not count toward a cost cap.`, "Fix the cost function. A model with no price in your table is a common cause."));
            }
          }

          if (latencyTimer) clearTimeout(latencyTimer);

          // Report actual cost to server
          if (policy.enforcementMode === "enforce" && isUsableNumber(costUsd) && costUsd > 0) {
            await this.recordCost(runId, costUsd, endUserId);
          }

          this.ingest({
            spanId,
            runId,
            spanType: "llm_call",
            input,
            output: result,
            modelId: currentModel,
            costUsd,
            latencyMs,
            createdAt,
            metadata: {
              orchestrationAttempt: attempt,
              orchestrationModel: currentModel,
              orchestrationOriginalModel: model,
              orchestrationIsFallback: isFallback,
              orchestrationFallbackReason: fallbackReason ?? null,
              orchestrationFinal: true,
              orchestrationFailOpen: this._lastFailOpen,
              orchestrationPolicy: JSON.stringify(policy),
            },
          });

          return result;
        } catch (thrown) {
          const latencyMs = msSince(begun);
          if (latencyTimer) clearTimeout(latencyTimer);
          lastError = thrown;
          const error = readableError(thrown);
          aTryFailed = true;

          const retryable = isRetryableError(error, policy.retryPolicy.retryableErrors);
          const isLastAttempt = attempt === maxAttempts;
          const wasLatencyAbort = isLatencyAbort(error);
          const willRetry = retryable && !isLastAttempt;
          const isLastTry = !willRetry && modelIndex === allModels.length - 1;

          this.ingest({
            spanId,
            runId,
            // An `error` step ends the run as failed, so it is only right when no model is left to try.
            spanType: isLastTry && !rootEndsRun ? "error" : "llm_call",
            errorType: thrownName(error),
            errorMessage: integrationPayload(errorText(error), { cut: false }),
            input,
            output: errorText(error),
            modelId: currentModel,
            costUsd: 0,
            latencyMs,
            createdAt,
            metadata: withErrorCode({
              orchestrationAttempt: attempt,
              orchestrationModel: currentModel,
              orchestrationOriginalModel: model,
              orchestrationIsFallback: isFallback,
              orchestrationFallbackReason: fallbackReason ?? null,
              orchestrationError: true,
              orchestrationLatencyAbort: wasLatencyAbort,
              orchestrationRetryable: retryable,
              orchestrationWillRetry: willRetry,
              orchestrationFailOpen: this._lastFailOpen,
              orchestrationPolicy: JSON.stringify(policy),
            }, error),
          });

          if (willRetry) {
            const delay = policy.retryPolicy.backoffMs * Math.pow(policy.retryPolicy.backoffMultiplier, attempt - 1);
            await sleep(delay);
            continue;
          }

          break;
        }
      }
    }

    if (lastError instanceof Error) throw lastError;
    throw new UncoilError(
      "fallbacks_exhausted",
      `All fallback models failed after trying ${allModels.length} model${allModels.length === 1 ? "" : "s"} (${allModels.join(", ")}).`,
      "Check the model list in your fallback chain and the retry policy.",
    );
  }
}


export type StepType = 'agent' | 'llm' | 'tool' | 'retrieval' | 'span' | (string & {});

/** A step in progress. Set its output and anything it measured before it ends. */
export class Step {
  readonly id = createId();
  output: unknown;
  /** @internal What to send in place of an output that waits for `captureAllText`. */
  heldOutput?: string;
  /** @internal Set for streams, whose errors versions before 0.9.0 missed: only the error's type is sent without `captureAllText`. */
  heldError?: boolean;
  /** @internal Why the step failed although its code returned, as told by `failedWhen`. */
  failure?: Error;
  metadata: Record<string, any>;
  fields: Partial<Pick<SpanData, 'modelId' | 'inputTokens' | 'outputTokens' | 'costUsd' | 'ttftMs'>> = {};

  constructor(readonly name: string, readonly type: StepType, readonly input?: unknown, metadata?: Record<string, any>, private readonly report?: (error: UncoilError) => void) {
    this.metadata = { ...(metadata ?? {}) };
  }

  setOutput(output: unknown) {
    this.output = output;
    return this;
  }

  /** Record what the step measured (model, tokens, cost, time to first token in ms); anything not listed goes into metadata, and so do the fields of a `metadata` object. */
  set({ model, inputTokens, outputTokens, costUsd, ttftMs, metadata, ...rest }: { model?: string; inputTokens?: number; outputTokens?: number; costUsd?: number; ttftMs?: number; metadata?: unknown; [key: string]: any }) {
    if (model !== undefined) this.fields.modelId = model;
    const measured = { inputTokens, outputTokens, costUsd, ttftMs };
    for (const [key, value] of Object.entries(measured) as [keyof typeof measured, number | undefined][]) {
      if (value === undefined) continue;
      if (isUsableNumber(value)) {
        this.fields[key] = value;
        if (key === 'costUsd') delete this.metadata.costUnknown;
        continue;
      }
      // Ingest shows such a step as "cost unknown" instead of $0.
      if (key === 'costUsd' && this.fields.costUsd === undefined) this.metadata.costUnknown = true;
      this.report?.(new UncoilError("bad_number", `step.set ignored ${key}=${String(value)} on "${this.name}"; the server only accepts finite numbers of at least 0.`, "Pass a finite, non-negative number, or leave the field out."));
    }
    const fields = typeof metadata === 'object' && !Array.isArray(metadata) ? metadata : { metadata };
    Object.assign(this.metadata, metadata == null ? {} : fields, rest);
    return this;
  }
}

export interface StepOptions {
  type?: StepType;
  input?: unknown;
  metadata?: Record<string, any>;
  client?: UncoilClient;
  /** Start a new run with this id (used by traceAgent). */
  runId?: string;
  /** Send this step as the run's end (run_end or error), which marks the run completed or failed. */
  root?: boolean;
  /** This step is an agent called inside another one (used by traceAgent). It can have limits of its own. */
  nested?: boolean;
  /** With `root`: stop the run once it starts more than this many steps (nested steps count). */
  maxSteps?: number;
  /** With `root`: Spend Guard limits (cost cap, loop stop, kill switch) checked before every step of the run. `"safe"` uses the default limits. */
  guard?: GuardPolicy | 'safe';
}

let defaultClientInstance: UncoilClient | undefined;
/** The shared client used when no client is passed and no trace is active, so setup warnings print once. */
export function defaultClient() {
  return (defaultClientInstance ??= new UncoilClient());
}

/**
 * Record one step of the agent. Steps started inside `fn` become its children, so the trace shows which step
 * called which. The step ends when `fn` settles; its return value is the output unless one was set.
 *
 *     const docs = await span("search-docs", (step) => search(query), { type: "tool", input: query });
 */
export async function span<T>(name: string, fn: (step: Step) => T | Promise<T>, options: StepOptions = {}): Promise<T> {
  if (isUnrecorded()) return fn(new Step(name, options.type ?? 'span', options.input, options.metadata));
  const parent = activeStep();
  const client = options.client ?? parent?.client ?? defaultClient();
  const step = new Step(name, options.type ?? 'span', options.input, options.metadata, (error) => client.report(error));
  const inheritedRun = options.runId || parent?.runId || currentRunId();
  const runId = inheritedRun === "unknown" ? createId() : inheritedRun;
  // A step outside any run gets a run of its own, which has to end with it.
  const ownRunRoot = !options.root && inheritedRun === "unknown" ? createId() : undefined;
  const started = Date.now();
  const begun = clock();
  const startedAt = nextMoment();
  const outer = !options.root && parent?.runId === runId ? parent : undefined;
  const isAgent = options.root || options.nested;
  const context: StepContext = { runId, spanId: step.id, traceName: options.root || ownRunRoot ? name : outer?.traceName, client: options.client ?? parent?.client, brokenStream: isAgent ? {} : outer?.brokenStream, chainId: currentChainId() };
  const fields = client.runFields();
  context.agent = isAgent ? {
    client: outer?.agent?.client ?? client, nested: !options.root, open: true,
    fields: outer?.agent ? fillGaps(outer.agent.fields, fields) : fields,
  } : outer?.agent;
  const guardPolicy = isAgent ? resolveGuard(options.guard) : undefined;
  // `guard` checks this step: a root has nothing around it. `ownGuard` is the one this agent brings for the steps inside it.
  const guard = outer?.guard;
  let ownGuard: SpendGuard | undefined;
  context.stepLimit = isAgent ? createStepLimit(options.maxSteps, !options.root, outer?.stepLimit, context.agent) : outer?.stepLimit;
  context.guard = guard;
  const guardStep = { name, type: step.type, input: options.input, agent: outer?.agent, nestedAgent: options.nested };
  let reserved = 0, reported = false;
  // The guard hears of this step once, also when a stop turns its good end into an error.
  const report = (result: GuardStepResult) => { if (!reported) guard?.afterStep(guardStep, result, reserved); reported = true; };
  // A step started under another run id has no parent there, so the trace tree never links across runs.
  const parentSpanId = options.root ? undefined : ownRunRoot ?? (parent?.runId !== runId ? undefined : parent?.spanId);
  let closed: (() => void) | undefined;
  const finish = (thrown?: unknown, alreadySent = false) => {
    closed?.();
    if (isAgent) {
      // Agents still running inside from here on are no longer held to this one's limits.
      context.agent!.open = false;
      if (context.stepLimit && context.stepLimit !== outer?.stepLimit) context.stepLimit.ended = true;
      ownGuard?.close();
    }
    // Whatever goes wrong while the step is described, the app gets its own result or error, and the step still ends.
    try { send(thrown, alreadySent); } catch {
      const failed = thrown !== undefined;
      void client.ingest({
        spanId: step.id, runId, parentSpanId: options.root ? undefined : parentSpanId, toolName: name,
        spanType: options.root ? (failed ? 'error' : 'run_end') : step.type, latencyMs: msSince(begun), costUsd: 0,
        createdAt: new Date(started).toISOString(), ...(failed ? { errorType: 'Error' } : {}),
      });
    }
  };
  const send = (thrown: unknown, alreadySent: boolean) => {
    const failed = thrown !== undefined;
    const error = readableError(thrown);
    const hidesError = failed && step.heldError && !alreadySent && !client.captureAllText && !(error instanceof GuardStopError || error instanceof StepLimitError);
    const message = !failed ? '' : hidesError ? thrownName(error) : errorText(error);
    // Without a model, tokens or cost of its own such a step can end its run itself. That saves a second step.
    const endsOwnRun = ownRunRoot !== undefined && (step.type === 'span' || step.type === 'agent') && Object.keys(step.fields).length === 0;
    const endsRun = options.root || endsOwnRun;
    if (failed && options.root) client.announceFailedRun(runId, failedStepName(thrown) ?? name);
    else if (failed) markFailedStep(thrown, name);
    else if (options.root) client.announceFinishedRun(runId);
    const causeId = failed ? causeStepId(thrown, step.id, startedAt) : undefined;
    const sent: SpanData = {
      spanId: step.id,
      runId,
      parentSpanId: endsRun ? undefined : parentSpanId,
      spanType: endsRun ? (failed ? 'error' : 'run_end') : step.type,
      toolName: step.name,
      input: step.input,
      // An agent that returned still has an answer to show next to the reason it failed.
      output: failed && thrown !== step.failure ? message : client.captureAllText ? step.output : step.heldOutput ?? step.output,
      latencyMs: msSince(begun),
      costUsd: 0,
      createdAt: new Date(started).toISOString(),
      metadata: withErrorCode({ ...step.metadata, ...(endsRun ? { stepType: step.type } : {}), ...(causeId ? { causeStepId: causeId } : {}) }, failed ? error : undefined),
      ...step.fields,
      ...(failed ? {
        errorType: thrownName(error),
        errorMessage: integrationPayload(message, { cut: false }),
        ...(error instanceof Error && error.stack && !hidesError ? { stackTrace: cleanStart(error.stack, hideSecrets, MAX_STACK_TRACE_CHARS) } : {}),
      } : {}),
    };
    client.ingest(sent);
    // Sent as the current step, or it would hang from the step it holds.
    if (ownRunRoot && !endsOwnRun) stepContext.run({ runId, spanId: ownRunRoot, chainId: currentChainId() }, () => client.ingest({
      runId, spanId: ownRunRoot, spanType: failed ? 'error' : 'run_end', toolName: name, traceName: name,
      input: sent.input, output: sent.output, latencyMs: sent.latencyMs, costUsd: 0, createdAt: sent.createdAt,
      errorType: sent.errorType, errorMessage: sent.errorMessage, metadata: { implicitRoot: true },
    }));
  };
  return stepContext.run(context, async () => {
    if (!options.root) {
      try { countStep(outer?.stepLimit, outer?.agent); } catch (limitError) {
        // Record why the run stopped before the error unwinds, so the trace shows the cause.
        client.ingest({
          spanId: createId(), runId, parentSpanId: parent?.spanId, toolName: 'loop_aborted',
          // Only the limit of the whole run ends the run; the agent around a nested one can go on without it.
          spanType: (limitError as StepLimitError).nested ? 'tool' : 'error',
          output: (limitError as Error).message, latencyMs: 0, costUsd: 0, createdAt: new Date().toISOString(),
          metadata: { reason: 'loop_aborted', maxSteps: (limitError as StepLimitError).maxSteps, attemptedStep: name },
          errorType: 'StepLimitError', errorMessage: (limitError as Error).message,
        });
        throw limitError;
      }
    }
    // The guard checks before the step runs; a stop throws here, so the step's own code never starts.
    if (guard) {
      try { reserved = guard.beforeStep(guardStep); } catch (stop) { markFailedStep(stop, name); throw stop; }
    }
    if (guardPolicy) context.guard = ownGuard = startGuard(guardPolicy, name, context, client, guard);
    const deadline = ownGuard && guardPolicy?.maxDurationMs !== undefined
      ? setTimeout(() => ownGuard?.enforceDeadline(), guardPolicy!.maxDurationMs) : undefined;
    (deadline as { unref?: () => void } | undefined)?.unref?.();
    closed = stepOpened(step.id, started, () => ({ runId, parentSpanId, spanType: step.type, toolName: name }), client);
    try {
      // A run whose agent was killed earlier refuses to start until someone resumes that agent.
      if (ownGuard) await ownGuard.start();
      if (ownGuard?.stopped) throw new GuardStopError(ownGuard.stopped);
      const result = await fn(step);
      if (step.output === undefined) step.setOutput(result);
      report(step.failure ? { ...step.fields, error: step.failure } : { ...step.fields, output: step.output });
      // A run stopped during its last step, or in a step that ignored the abort signal, still ends as stopped. The
      // exception is a framework that never saw the stop and finished the run: its answer is not thrown away.
      if (ownGuard?.stopped && !ownGuard.ranPastStop(result)) throw new GuardStopError(ownGuard.stopped);
      // `streamText` reports a model error through onError and ends its text normally, so the run would look fine.
      const broken = isAgent && !step.metadata.cancelled && hasNoAnswer(step.output) ? context.brokenStream?.error : undefined;
      if (broken) finish(broken, true); // the model call's own step has this text
      else finish(step.failure);
      return result;
    } catch (caught) {
      // An abort caused by the guard surfaces as GuardStopError, so callers always get the receipt.
      const stopping = ownGuard?.stopped ? ownGuard : guard;
      const error = stopping?.stopped && !stopping.ranPastStop() && !(readableError(caught) instanceof GuardStopError) ? new GuardStopError(stopping.stopped) : caught;
      report({ ...step.fields, error: caught ?? 'Unknown error' });
      finish(error ?? new Error('Unknown error'));
      throw error;
    } finally {
      if (deadline) clearTimeout(deadline);
      ownGuard?.close();
    }
  });
}

/** Whether an agent names a session or user that is not the run's. One run belongs to one session and one user. */
function namesSomeoneElse(own: RunFields, run: RunFields) {
  return (['sessionId', 'endUserId'] as const).some((key) => own[key] && own[key] !== run[key]);
}

/** The outer agent's values, with the nested agent's own where it has none. */
function fillGaps(outer: RunFields, own: RunFields): RunFields {
  return { ...own, ...Object.fromEntries(Object.entries(outer).filter(([, value]) => value !== undefined)) };
}

/** Start an agent's guard; when it trips, a `guard_stop` step with the receipt is added to the trace. */
function startGuard(policy: GuardPolicy, agent: string, context: StepContext, client: UncoilClient, outer?: SpendGuard) {
  const { runId, spanId } = context;
  const { nested, fields } = context.agent!;
  const remote = policy.remoteKillSwitch;
  return new SpendGuard({
    ...policy,
    ...(remote ? { remote: { ...(typeof remote === 'object' ? remote : {}), check: () => client.guardHalt(runId, agent) } } : {}),
    onStop: (receipt: GuardReceipt) => {
      // A stop can come from a timer or a kill switch call, where this run is not the current one.
      stepContext.run(context, () => client.ingest({
        spanId: createId(), runId, parentSpanId: spanId, toolName: 'guard_stop',
        // Only a stop of the whole run ends the run; the agent around a nested one can go on without it.
        spanType: receipt.dryRun || nested ? 'tool' : 'error',
        // Saved state and error text are content, so they go in the output, which follows captureContent and redaction.
        output: { message: receipt.message, checkpoint: receipt.checkpoint, errors: receipt.trail.flatMap((e) => e.error ? [e.error] : []) },
        latencyMs: 0, costUsd: 0, createdAt: receipt.stoppedAt,
        metadata: {
          reason: 'guard_stop', ...(nested ? {} : { primitive: receipt.primitive }), ...(receipt.dryRun ? { dry_run: true } : {}),
          // The message can quote error text, so it stays out of metadata, which captureContent does not strip.
          guardReceipt: { ...receipt, message: undefined, checkpoint: undefined, trail: receipt.trail.map(({ error: _error, ...entry }) => entry) },
        },
        ...(receipt.dryRun ? {} : { errorType: 'GuardStopError', errorMessage: receipt.message }),
      }));
      if (receipt.dryRun) warn(`Uncoil Spend Guard dry run: would have stopped "${agent}" (${receipt.reason}). ${describeStop(receipt)}`);
      return policy.onStop?.(receipt);
    },
  }, { runId, agent, userId: fields.endUserId, sessionId: fields.sessionId }, outer, context.agent);
}

// The innermost step that threw tags the error with its name, so the run's root can say where it failed.
const FAILED_STEP = Symbol('uncoil.failedStep');
function markFailedStep(error: unknown, name: string) {
  try {
    if (error && typeof error === 'object' && !(FAILED_STEP in error)) Object.defineProperty(error, FAILED_STEP, { value: name });
  } catch { /* frozen errors keep the root name */ }
}
function failedStepName(error: unknown): string | undefined {
  try { return error && typeof error === 'object' ? (error as Record<symbol, string | undefined>)[FAILED_STEP] : undefined; } catch { return undefined; }
}

/** Wrap a function so each call is recorded as a step, with its arguments and result. A wrapped method keeps its `this`. */
export function observe<A extends any[], R>(fn: (...args: A) => R | Promise<R>, options: StepOptions & { name?: string; captureInput?: boolean } = {}) {
  const name = options.name || fn.name || 'step';
  return lookLike(function (this: unknown, ...args: A): Promise<R> {
    return span(name, () => fn.apply(this, args), { ...options, input: options.captureInput === false ? undefined : args });
  }, fn);
}

/**
 * Keep one run open while an async generator agent is read. Its code runs inside the run only between a call to `next`
 * and the next `yield`, so what the reader does in between, or another stream, never lands in it. The items are kept
 * when they will be sent, and until there is one that counts as an answer.
 */
function traceStream(stream: AsyncGenerator<any, any, any>, keepItems: boolean, open: (body: (step: Step) => Promise<void>) => Promise<void>): AsyncGenerator<any, any, any> {
  const items: unknown[] = [];
  let count = 0;
  let answered = false;
  let run: { ready: Promise<void>; end: (error?: { cause: unknown }) => Promise<void> } | undefined;
  let context: ReturnType<typeof currentTraceContext>;
  let root: Step;

  const start = () => {
    let settle!: (error?: { cause: unknown }) => void;
    const ended = new Promise<void>((resolve, reject) => { settle = (error) => error ? reject(error.cause) : resolve(); });
    let finished!: Promise<void>;
    const ready = new Promise<void>((resolve, reject) => {
      finished = open((step) => {
        // Set now and filled as items pass, so a stream that is stopped early still shows what it sent.
        step.setOutput(items);
        step.heldError = true;
        context = currentTraceContext();
        root = step;
        resolve();
        return ended;
      });
      finished.catch(reject);
    });
    const end = (error?: { cause: unknown }) => {
      if (count) root.heldOutput = `[stream, ${count} parts]`;
      settle(error);
      return finished;
    };
    run = { ready, end };
  };

  const forward = async (call: () => Promise<IteratorResult<any, any>>, readerLeft = false) => {
    // A stream closed before its first item never ran the agent, so there is no run to record.
    if (!run) return call();
    await run.ready;
    let result: IteratorResult<any, any>;
    try {
      result = await stepContext.run(context!, call);
    } catch (error) {
      await run.end({ cause: error });
      throw error;
    }
    if (!result.done) {
      // Items past this count could never fit in the recorded output, so a long stream is not kept in memory.
      count += 1;
      if ((keepItems || !answered) && items.length < MAX_PAYLOAD_CHARS) items.push(result.value);
      answered ||= !hasNoAnswer(result.value);
    } else if (readerLeft) {
      root!.metadata.cancelled = true;
      await run.end().catch(() => {}); // recorded on the run; a reader that already left gets no error
    } else {
      await run.end();
    }
    return result;
  };

  return Object.assign(Object.create(Object.getPrototypeOf(stream)), {
    next: (...value: [] | [unknown]) => { if (!run) start(); return forward(() => stream.next(...value)); },
    return: (value: unknown) => forward(() => stream.return(value), true),
    throw: (error: unknown) => forward(() => stream.throw(error)),
  });
}

/**
 * Whether a response still streams. Event streams and JSON lines do, and `application/json` counts as one piece. For the
 * other types the body decides: text, bytes, a Blob or a form makes a byte stream, which can hand out a "byob" reader,
 * and a plain ReadableStream cannot. Bun refuses that reader for every body, so there they all count as streams.
 */
function isStreamedResponse(value: unknown): value is Response {
  try { if (!(value instanceof Response)) return false; } catch { return false; } // no Response here, or a revoked proxy
  if (!value.body || value.bodyUsed || value.body.locked) return false;
  const type = value.headers.get('content-type') ?? '';
  if (/event-stream|ndjson|jsonl|json-seq/i.test(type)) return true;
  if (/^application\/json\s*(;|$)/i.test(type)) return false;
  try {
    value.body.getReader({ mode: 'byob' }).releaseLock();
    return false;
  } catch {
    return true;
  }
}

/** The same response around another body. A framework's own class (NextResponse) is kept if its constructor takes a body. */
function withBody(response: Response, body: ReadableStream): Response {
  const init = { status: response.status, statusText: response.statusText, headers: response.headers };
  const Same = response.constructor as typeof Response;
  if (Same !== Response) {
    try {
      const copy = new Same(body, init);
      if (copy.body === body && copy.status === init.status) return copy;
    } catch { /* a constructor of another shape */ }
  }
  return new Response(body, init);
}

/**
 * Keep the run open while the body of a returned `Response` is read. The agent's stream is read inside the run, one
 * chunk for each chunk the reader asks for, and passed on untouched. `finished` settles once the run is recorded.
 */
function traceResponse(response: Response, step: Step, args: unknown[], finished: () => Promise<unknown>) {
  const context = stepContext.getStore()!;
  const type = response.headers.get('content-type') ?? '';
  const isText = !type || /^text\/|json|xml/i.test(type);
  const decoder = new TextDecoder();
  let text = '';
  let bytes = 0;
  let left = false;
  let over = false;
  let flushedBefore: boolean | undefined;
  const flushesAtReturn = flushCalls;
  let reader: ReadableStreamDefaultReader<Uint8Array>;
  let settle!: (error?: { cause: unknown }) => void;
  const ended = new Promise<void>((resolve, reject) => { settle = (error) => error ? reject(error.cause) : resolve(); });

  // Waits until the run is recorded. How the run ended never changes what the reader gets.
  const end = async (error?: { cause: unknown }) => {
    if (!over) {
      over = true;
      const size = `[${type || 'stream'}, ${bytes} bytes]`;
      step.setOutput(isText ? text : size);
      if (bytes) step.heldOutput = size;
      step.heldError = true;
      if (left) step.metadata.cancelled = true;
      settle(left ? undefined : error);
    }
    await finished().catch(() => {});
    // A route that called flush() before it returned may be frozen once the body ends, so its last spans go first.
    // Only what is waiting now: on a busy server new spans keep coming.
    if (flushedBefore) {
      const sends = new Set<Promise<unknown>>();
      sends.add(Promise.allSettled([...pendingSends]).then(() => sends.clear()));
      await waitFor(sends, STREAM_END_WAIT_MS);
    }
  };
  const keep = (chunk: unknown) => {
    if (!(chunk instanceof Uint8Array)) return;
    bytes += chunk.byteLength;
    // Cut to size when the step is sent. A very long answer is not kept in memory.
    if (isText) text = addText(text, decoder.decode(chunk, { stream: true }));
  };

  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      flushedBefore ??= flushCalls !== flushesAtReturn;
      let result: ReadableStreamReadResult<Uint8Array>;
      try {
        result = await stepContext.run(context, () => reader.read());
      } catch (error) {
        // A closed tab aborts the request, which can break the agent's stream just before the body itself is cancelled.
        await sleep(0);
        left ||= args.some((arg) => wasAborted(arg) || wasAborted((arg as { signal?: unknown } | undefined)?.signal));
        await end({ cause: error });
        throw error;
      }
      if (left) return;
      if (result.done) {
        await end();
        if (!left) controller.close();
        return;
      }
      keep(result.value);
      controller.enqueue(result.value);
    },
    async cancel(reason) {
      left = true;
      flushedBefore ??= flushCalls !== flushesAtReturn;
      const stopped = stepContext.run(context, () => reader.cancel(reason));
      const recorded = end();
      try { await stopped; } finally { await recorded; }
    },
  }, { highWaterMark: 0 });

  const traced = withBody(response, body);
  reader = response.body!.getReader();
  return { response: traced, ended };
}

/** What `failedWhen` says about a result: the error to record, or undefined for a good result. A faulty check never breaks the agent. */
function reportedFailure<R>(failedWhen: (result: R) => unknown, result: R, client: UncoilClient): Error | undefined {
  let problem: string;
  try {
    const answer = failedWhen(result);
    if (!answer) return undefined;
    if (answer instanceof Error) return answer;
    if (typeof (answer as PromiseLike<unknown>).then !== 'function') {
      const failure = new Error(typeof answer === 'string' ? answer : 'The agent reported that it failed.');
      failure.name = 'AgentFailed';
      failure.stack = undefined; // it would only show the SDK's own code
      return failure;
    }
    Promise.resolve(answer).catch(() => {});
    problem = 'returned a promise';
  } catch (error) {
    problem = `threw ${error instanceof Error ? error.name : 'an error'}`;
  }
  client.report(new UncoilError('bad_failed_when', `failedWhen ${problem}, so the run was recorded as completed.`, 'Pass a function that is not async and returns true, a reason or an Error for a failed result.'));
  return undefined;
}

/** Marks what `traceAgent` returns, so `uncoil rerun` traces only a function that is not traced yet. */
const markTraced = <T extends Function>(agent: T, original: Function): T => Object.defineProperty(lookLike(agent, original), Symbol.for('uncoil.tracedAgent'), { value: true }) as T;

/**
 * Wrap an agent's entry point. Each call is one trace: a new run id, and a root step that every step recorded
 * inside it hangs from. The root is sent as run_end (or error) when the call settles, or when the stream ends for an
 * agent written as an `async function*` or one that returns a streamed `Response`. A wrapped method keeps its `this`.
 * Called while another traced agent of the same project is running, it is a step of that agent's run instead, unless it
 * names a session or user that is not the run's, or `separateRun` is set.
 */
export function traceAgent<T extends (...args: any[]) => Promise<any> | AsyncGenerator<any, any, any>>(
  func: T,
  config: UncoilConfig & {
    name?: string; maxSteps?: number; guard?: GuardPolicy | 'safe';
    /** Always record a run of its own, also when another traced agent calls this one. For batch scripts and background jobs. */
    separateRun?: boolean;
    /**
     * For an agent that returns its failures instead of throwing them. Gets the result; return true, a reason or an
     * Error to record the run as failed. The caller still gets the result. Streamed answers are not checked.
     */
    failedWhen?: (result: Awaited<ReturnType<T>>) => boolean | string | Error | null | undefined;
  } = {}
): T {
  const client = new UncoilClient(config);
  const name = config.name || func.name || 'agent';
  const record = <R>(args: any[], fn: (step: Step) => R | Promise<R>) => {
    const caller = config.separateRun ? undefined : stepContext.getStore()?.agent;
    const place = caller?.open && caller.client.sendsWith(client) && !namesSomeoneElse(client.runFields(), caller.fields) ? { nested: true } : { runId: createId(), root: true };
    return span<R>(name, fn, { type: 'agent', client, input: client.captureAllText ? args : undefined, maxSteps: config.maxSteps, guard: config.guard, ...place });
  };
  const streamNotChecked = () => client.report(new UncoilError('failed_when_stream', `failedWhen does not check streamed answers, so it was skipped for "${name}".`, 'Throw an error in the stream to record the run as failed.'));
  if (Object.prototype.toString.call(func) === '[object AsyncGeneratorFunction]') {
    if (config.failedWhen) streamNotChecked();
    return markTraced(function (this: unknown, ...args: any[]) {
      return traceStream(func.apply(this, args) as AsyncGenerator, client.captureAllText, (body) => record(args, body));
    }, func) as unknown as T;
  }
  return markTraced(function (this: unknown, ...args: any[]) {
    return new Promise((resolve, reject) => {
      const run: Promise<unknown> = record<unknown>(args, async (step) => {
        const result = await func.apply(this, args);
        if (!isStreamedResponse(result)) {
          if (config.failedWhen && (typeof result?.[Symbol.asyncIterator] === 'function' || typeof result?.getReader === 'function')) streamNotChecked();
          else if (config.failedWhen) step.failure = reportedFailure(config.failedWhen, result, client);
          return result;
        }
        if (config.failedWhen) streamNotChecked();
        const traced = traceResponse(result, step, args, () => run);
        resolve(traced.response); // the caller gets the response now; the run goes on until its body ends
        return traced.ended;
      });
      run.then(resolve, reject);
    });
  }, func) as unknown as T;
}

/** The client of the active trace (for example the one traceAgent was given), or the shared default. */
const currentClient = () => currentTraceContext()?.client ?? defaultClient();

/** Record a finished model call. It is attached to the step it was made in, or is a run of its own outside a run. */
export const llmCall = (data: Omit<SpanData, 'spanType'>) =>
  currentClient().ingest({ ...data, spanType: 'llm_call' });

/** Record a finished tool call. It is attached to the step it was made in, or is a run of its own outside a run. */
export const toolCall = (data: Omit<SpanData, 'spanType'>) =>
  currentClient().ingest({ ...data, spanType: 'tool_call' });

export const decision = (data: Omit<SpanData, 'spanType'>) =>
  currentClient().ingest({ ...data, spanType: 'decision' });

export { wrapOpenAI, wrapAnthropic, type IntegrationOptions } from "./integrations/providers";
export { wrapGoogleGenAI } from "./integrations/google-genai";
export { UncoilLangGraphHandler } from "./integrations/langgraph";
export { UncoilMastraExporter, mastraGuard } from "./integrations/mastra";
export { uncoilMiddleware } from "./integrations/vercel-ai";
export { traceTools } from "./integrations/tools";
export { UncoilTracingProcessor } from "./integrations/openai-agents";
export { UncoilClaudeAgent } from "./integrations/claude-agent";
export { init, uninit } from "./integrations/auto";
export { runDoctor, formatReport, maskKey, type DoctorReport, type DoctorCheck, type DoctorOptions } from "./doctor";
export { Eval, exactMatch, includes, formatEval, type EvalCase, type EvalOptions, type EvalReport, type EvalCaseResult, type Scorer, type ScorerArgs } from "./eval";
