import { redactPayload } from "./redaction.ts";
import { namesInLine, type Analysis, type StepKind } from "./tools/log-checker.ts";
import { scrub } from "./tools/log-scrubber.ts";

/**
 * A run a person keeps from a log they pasted into the log checker. It is built and masked in their browser, carried to the app's
 * own page there, and only sent when they press save.
 */
export type KeptStep = {
  name: string;
  kind: StepKind;
  failed: boolean;
  error?: string;
  model?: string;
  /** Milliseconds after the run started. */
  atMs: number;
  durationMs: number;
  inputTokens?: number;
  outputTokens?: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
  input?: string;
  output?: string;
};

export type KeptRun = {
  id: string;
  /** When the person chose to keep it, in milliseconds. The saved run ends then, also when saving is tried again. */
  keptAt: number;
  /** When the run happened, if the log says so. */
  loggedAt?: string;
  steps: KeptStep[];
  /** Steps of the log that did not fit. */
  leftOut: number;
  /** Secrets and personal details replaced by a label. */
  hidden: number;
};

export const MAX_KEPT_STEPS = 500;
export const MAX_KEPT_BYTES = 900_000;
const MAX_TEXT = 10_000;
/** A run waits this long in the browser to be saved. */
export const KEEP_WAIT_MS = 24 * 3_600_000;
const MAX_RUN_MS = 30 * 24 * 3_600_000;
const KINDS: readonly StepKind[] = ["llm", "tool", "retrieval", "agent", "other"];
const LABEL = /\[(?:REDACTED_[A-Z_]+|[A-Z]+(?:_[A-Z]+)*_\d+)\]/g;

const textOf = (value: unknown) => (value === undefined || value === null ? "" : typeof value === "string" ? value : JSON.stringify(value) ?? "");
const labels = (text: string) => text.match(LABEL)?.length ?? 0;
const byteLength = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).byteLength;

/** Masks one text and says how many values it hid. Masked before it is cut, so a cut cannot leave half a secret behind. */
function hide(value: unknown): { text: string; hidden: number } {
  const before = textOf(value);
  if (!before) return { text: "", hidden: 0 };
  const text = scrub(redactPayload(before)).text;
  return { text, hidden: Math.max(0, labels(text) - labels(before)) };
}

/** The steps to keep: all of them, or a stretch that holds the first failure with a little after it. */
function stretch(count: number, failedAt: number | undefined) {
  const start = Math.max(0, Math.min((failedAt ?? 0) + 50 - MAX_KEPT_STEPS, count - MAX_KEPT_STEPS));
  return { start, end: Math.min(count, start + MAX_KEPT_STEPS) };
}

/** Turns what the checker read into a run that can be kept. */
export function buildKeptRun(analysis: Analysis, id = `kept_${crypto.randomUUID()}`): KeptRun {
  const { start, end } = stretch(analysis.steps.length, analysis.firstFailure?.index);
  const picked = analysis.steps.slice(start, end);
  const startedAt = Math.min(...picked.flatMap((step) => step.startMs ?? []));
  let hidden = 0;
  const clean = (value: unknown) => {
    const result = hide(value);
    hidden += result.hidden;
    return result.text;
  };
  let next = 0;
  const steps = picked.map((step): KeptStep => {
    const durationMs = Math.min(MAX_RUN_MS, Math.max(0, Math.round(step.durationMs ?? 0)));
    const atMs = step.startMs === undefined ? next : Math.min(MAX_RUN_MS, Math.round(step.startMs - startedAt));
    next = atMs + Math.max(1, durationMs);
    const counted = !step.tokensEstimated;
    const output = clean(step.output);
    const error = step.error === step.output ? output : clean(step.error);
    // A log line names its own step, so the name is read again from the masked line.
    const { name, model } = analysis.format === "text-log" ? namesInLine(output) : { name: clean(step.fullName ?? step.name), model: clean(step.model) };
    return {
      name: name.slice(0, 120) || "step", kind: step.kind, failed: step.status === "error", error: error.slice(0, 2_000) || undefined,
      model: model?.slice(0, 120) || undefined, atMs, durationMs,
      inputTokens: counted ? step.inputTokens : undefined, outputTokens: counted ? step.outputTokens : undefined,
      cacheReadTokens: step.cacheReadTokens, cacheWriteTokens: step.cacheWriteTokens,
      input: clean(step.input) || undefined, output: output || undefined,
    };
  });
  const run: KeptRun = { id, keptAt: Date.now(), loggedAt: startedAt > 1e11 && startedAt < 1e14 ? new Date(startedAt).toISOString() : undefined, steps: [], leftOut: analysis.steps.length - picked.length, hidden };
  // Long texts are shortened together until the whole run fits in one request.
  for (let limit = MAX_TEXT; ; limit = Math.floor(limit / 2)) {
    const cut = (text: string | undefined) => (text && text.length > limit ? `${text.slice(0, limit)} [shortened]` : text);
    run.steps = steps.map((step) => ({ ...step, input: cut(step.input), output: cut(step.output) }));
    if (limit < 100 || byteLength(run) <= MAX_KEPT_BYTES) return run;
  }
}

const isObj = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const optionalText = (value: unknown, max: number) => value === undefined || (typeof value === "string" && value.length <= max);
const optionalCount = (value: unknown, max: number) => value === undefined || (typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= max);

/** A kept run from another page or a request, or null when it is anything else. */
export function readKeptRun(value: unknown, now = Date.now()): KeptRun | null {
  if (!isObj(value) || typeof value.id !== "string" || !/^kept_[0-9a-f-]{36}$/.test(value.id)) return null;
  // A computer's clock can be a little ahead of ours.
  if (typeof value.keptAt !== "number" || !(value.keptAt > now - KEEP_WAIT_MS && value.keptAt < now + 3_600_000)) return null;
  if (!Array.isArray(value.steps) || value.steps.length < 1 || value.steps.length > MAX_KEPT_STEPS) return null;
  if (value.loggedAt !== undefined && (typeof value.loggedAt !== "string" || value.loggedAt.length > 40 || Number.isNaN(Date.parse(value.loggedAt)))) return null;
  const steps: KeptStep[] = [];
  for (const step of value.steps) {
    if (!isObj(step) || typeof step.name !== "string" || !step.name || step.name.length > 120 || typeof step.failed !== "boolean" || !KINDS.includes(step.kind as StepKind)) return null;
    if (![step.atMs, step.durationMs].every((ms) => ms !== undefined && optionalCount(ms, MAX_RUN_MS))) return null;
    if (![step.inputTokens, step.outputTokens, step.cacheReadTokens, step.cacheWriteTokens].every((count) => optionalCount(count, 1e9))) return null;
    if (!optionalText(step.error, 2_000) || !optionalText(step.model, 120) || !optionalText(step.input, MAX_TEXT + 20) || !optionalText(step.output, MAX_TEXT + 20)) return null;
    const { name, kind, failed, error, model, atMs, durationMs, inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens, input, output } = step as KeptStep;
    steps.push({ name, kind, failed, error, model, atMs, durationMs, inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens, input, output });
  }
  const count = (n: unknown) => (typeof n === "number" && Number.isInteger(n) && n >= 0 ? n : 0);
  return { id: value.id, keptAt: Math.round(value.keptAt), loggedAt: value.loggedAt as string | undefined, steps, leftOut: count(value.leftOut), hidden: count(value.hidden) };
}
