import { failedStepIds } from "./failed-steps.ts";
import { recoveredFailures } from "./step-fix.ts";
import { isFailed, stepName } from "./trace-diff.ts";
import type { SpanRow } from "./tinybird";

export type ListedStep = Pick<SpanRow, "spanId" | "parentSpanId" | "spanType" | "toolName" | "modelId" | "errorType" | "errorMessage" | "latencyMs" | "costUsd" | "createdAt" | "input" | "timedOut">;
/** Redacts recorded text and puts it on one line. The project's own rules live with the caller. */
type Cleaners = { text: (value: unknown) => string; error: (value: unknown) => string };

export const MAX_LISTED_STEPS = 60;
const MAX_LIST_BYTES = 12_288;
const NAME_CHARS = 80;
const ERROR_CHARS = 160;
// In a long run, this many failures and this many steps before and after one come before anything else.
const FAILURES_KEPT = 12;
const STEPS_BEFORE = 15;
const STEPS_AFTER = 3;
// An id with a space, a bracket or a control character, or one over get_span's limit, would not survive the trip back.
const USABLE_ID = /^[\w.:/+=@#%~-]{1,200}$/;
// The ids our SDKs and OpenTelemetry make. Random digits in one can look like a phone or card number to the redaction.
const RANDOM_ID = /^(?:[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}|(?=\d*[a-f])(?:[0-9a-f]{16}|[0-9a-f]{32}))$/i;

const startedTogether = (a: ListedStep, b: ListedStep) => a.createdAt === b.createdAt && a.parentSpanId === b.parentSpanId;

/**
 * One row per step, in start order. A streamed step is stored as several rows and gets the cost of all of them.
 * Start times are whole milliseconds. Of two steps that share one, the quicker goes first: when they ran one after
 * the other, the second can only have started in the same millisecond if the first was done by then.
 */
export function oneRowPerStep<T extends ListedStep>(spans: T[]): T[] {
  const byId = new Map<string, T>();
  for (const span of spans) {
    const seen = byId.get(span.spanId);
    if (!seen) {
      byId.set(span.spanId, { ...span, costUsd: Number(span.costUsd) || 0, latencyMs: Number(span.latencyMs) || 0 });
      continue;
    }
    seen.costUsd += Number(span.costUsd) || 0;
    seen.timedOut ||= span.timedOut;
    seen.latencyMs = Math.max(seen.latencyMs, Number(span.latencyMs) || 0);
    if (!isFailed(seen) && isFailed(span)) Object.assign(seen, { spanType: span.spanType, errorType: span.errorType, errorMessage: span.errorMessage });
  }
  const steps = [...byId.values()];
  for (let from = 0, to = 1; from < steps.length; from = to, to += 1) {
    while (to < steps.length && startedTogether(steps[from], steps[to])) to += 1;
    if (to - from > 1) steps.splice(from, to - from, ...steps.slice(from, to).sort((a, b) => a.latencyMs - b.latencyMs));
  }
  return steps;
}

/** Every position once, most useful first: failures, the steps they sit in, what led up to them, the ends of the run, the rest. */
function byInterest(steps: ListedStep[], failed: Set<string>, position: Map<string, number>): number[] {
  const failures = steps.flatMap((step, index) => (failed.has(step.spanId) ? [index] : []));
  // An agent can get past its first error and die on its last, so both ends of a long row of failures stay.
  const kept = failures.length > FAILURES_KEPT ? [...failures.slice(0, FAILURES_KEPT / 2), ...failures.slice(-FAILURES_KEPT / 2)] : failures;
  const order = new Set(kept);
  for (const index of kept) {
    const seen = new Set<number>();
    for (let up = position.get(steps[index].parentSpanId); up !== undefined && !seen.has(up) && seen.size < 10; up = position.get(steps[up].parentSpanId)) seen.add(up);
    for (const up of seen) order.add(up);
  }
  for (const index of kept.length ? [kept[0], kept[kept.length - 1]] : []) {
    for (let near = 1; near <= STEPS_BEFORE; near += 1) {
      if (index - near >= 0) order.add(index - near);
      if (near <= STEPS_AFTER && index + near < steps.length) order.add(index + near);
    }
  }
  order.add(0).add(steps.length - 1);
  steps.forEach((_, index) => order.add(index));
  return [...order];
}

/**
 * The steps of a run for a coding agent: one short line each, in start order, with the id that get_span takes.
 * Names, times and errors only, never recorded input or output. A long run keeps its failures and the steps around
 * them, says which steps it left out, and `fromStep` reads on from any step number.
 * `spans` must be in start order.
 */
export function listSteps(spans: ListedStep[], clean: Cleaners, fromStep?: number): string {
  const steps = oneRowPerStep(spans);
  if (!steps.length) return "";
  if (fromStep !== undefined && fromStep > steps.length) return `steps: this run has ${steps.length}, so there is no step ${fromStep}`;
  const position = new Map(steps.map((step, index) => [step.spanId, index]));
  const failed = failedStepIds(steps);
  const recovered = recoveredFailures(steps);

  const line = (step: ListedStep, index: number) => {
    const origin = failed.has(step.spanId);
    const parent = position.get(step.parentSpanId);
    // How a run is closed is our own bookkeeping: run_end is the agent itself, and "error" only repeats the state.
    const type = step.spanType === "run_end" ? "agent" : step.spanType === "error" ? "" : clean.text(step.spanType).slice(0, 30);
    let state = "ok";
    if (origin) state = recovered.has(step.spanId) ? "FAILED, the same call worked later" : "FAILED";
    else if (isFailed(step)) state = "failed with a step inside it";
    // Without an error type, the run and its error count treat the step as fine. The message can still matter.
    else if (step.errorMessage) state = "ok, with an error message";
    const error = origin || state !== "ok" && !isFailed(step) ? [step.errorType, step.errorMessage].filter(Boolean).map(clean.error).join(": ").slice(0, ERROR_CHARS) : "";
    return [
      `${index + 1}. ${clean.text(stepName(step)).slice(0, NAME_CHARS)}${type ? ` (${type})` : ""}`,
      parent === undefined ? "" : `inside ${parent + 1}`,
      state,
      `${Math.round(step.latencyMs)}ms`,
      step.costUsd > 0 ? `$${step.costUsd.toFixed(4)}` : "",
      USABLE_ID.test(step.spanId) && (RANDOM_ID.test(step.spanId) || clean.text(step.spanId) === step.spanId) ? `id ${step.spanId}` : "no usable id",
      error,
    ].filter(Boolean).join(" | ");
  };

  const wanted = fromStep === undefined ? byInterest(steps, failed, position) : steps.map((_, index) => index).slice(fromStep - 1);
  const lines = new Map<number, string>();
  let bytes = 0;
  for (const index of wanted.slice(0, MAX_LISTED_STEPS)) {
    const text = line(steps[index], index);
    bytes += Buffer.byteLength(text) + 1;
    if (bytes > MAX_LIST_BYTES) break;
    lines.set(index, text);
  }

  const partial = lines.size < steps.length ? ` (${lines.size} of ${steps.length} shown, get_run with fromStep reads the others)` : "";
  // Two steps that both started and ended within one millisecond leave no trace of which came first.
  const tied = steps.some((step, index) => index > 0 && step.latencyMs < 1 && startedTogether(step, steps[index - 1]));
  const out = [`steps in start order${tied ? ", though steps that started in the same millisecond can be swapped" : ""}${partial}. get_span reads the input and output of one by its id:`];
  let next = 0;
  const skipTo = (index: number) => { if (index > next) out.push(index === next + 1 ? `   step ${index} not shown` : `   steps ${next + 1} to ${index} not shown`); };
  for (const index of [...lines.keys()].sort((a, b) => a - b)) {
    skipTo(index);
    out.push(lines.get(index)!);
    next = index + 1;
  }
  skipTo(steps.length);
  return out.join("\n");
}
