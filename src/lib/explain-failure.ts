import { needsReconciliation } from "./delivery-uncertainty.ts";
import { STEP_LIMIT } from "./error-group-fix.ts";
import { failedStepIds } from "./failed-steps.ts";
import { redactString } from "./redaction.ts";
import { findRepeatedToolCalls } from "./trace-loops.ts";

export type ExplainSpan = {
  parentSpanId?: string;
  spanId: string;
  spanType: string;
  createdAt: string;
  latencyMs?: number;
  costUsd?: number;
  inputTokens?: number;
  outputTokens?: number;
  modelId?: string;
  toolName?: string;
  traceName?: string;
  label?: string;
  input?: string | null;
  output?: string | null;
  errorType?: string;
  errorMessage?: string;
  timedOut?: boolean;
};

export type FailureExplanation = {
  stepId: string;
  /** The step that reported the step limit, when `stepId` is the call that was repeated before it. */
  limitStepId?: string;
  stepIndex: number;
  totalSteps: number;
  stepName: string;
  sentence1: string;
  burnedUsd: number;
  burnedTokens: number;
  afterUsd: number;
  afterTokens: number;
};

const KIND_ALIASES: Record<string, string> = {
  llm_call: "llm", generation: "llm", chat: "llm", model: "llm", tool_call: "tool", function: "tool",
};

function kind(span: ExplainSpan) {
  const lower = (span.spanType || "").toLowerCase();
  return KIND_ALIASES[lower] ?? lower;
}

function startMs(span: ExplainSpan) {
  const t = Date.parse(span.createdAt);
  return Number.isFinite(t) ? t : 0;
}

function nameOf(span: ExplainSpan) {
  return span.toolName || span.modelId || span.label || span.traceName || span.spanType || "span";
}

function modelOf(span: ExplainSpan) {
  return span.modelId || span.label || span.traceName || "the model";
}

function duration(ms: number) {
  return ms < 1000 ? `${Math.round(ms)}ms` : `${(ms / 1000).toFixed(1)}s`;
}

function money(value: number) {
  return `$${value.toFixed(value !== 0 && Math.abs(value) < 0.01 ? 4 : 2)}`;
}

function tokens(span: ExplainSpan) {
  return (span.inputTokens ?? 0) + (span.outputTokens ?? 0);
}

export function explainFailure(spans: ExplainSpan[], run?: { totalCostUsd?: number }): FailureExplanation | null {
  const ordered = spans
    .map((span, i) => ({ span, i }))
    .sort((a, b) => startMs(a.span) - startMs(b.span) || a.i - b.i)
    .map(({ span }) => span);
  // Older callers provide only the message. Stored spans always carry an error type field.
  const failures = failedStepIds(ordered, (span) => span.spanType === "error" || Boolean(span.errorType ?? span.errorMessage));
  const failedAll = ordered.filter((span) => failures.has(span.spanId));
  const errorText = (span: ExplainSpan) => span.errorMessage || span.errorType || "";
  // An error span at the top of the run often repeats the message of the step that failed; count it once.
  const failedSteps = failedAll.filter((span) => !(span.spanType === "error" && failedAll.some((other) => other !== span && other.spanType !== "error" && errorText(other) === errorText(span))));
  const index = ordered.indexOf(failedSteps[0] ?? failedAll[0]);
  if (index < 0) return null;

  let failed = ordered[index];
  let n = index + 1;
  let name = nameOf(failed);
  const error = failed.errorMessage || failed.errorType || "";
  const endMs = startMs(failed) + (failed.latencyMs ?? 0);
  const after = ordered.filter((s) => startMs(s) > endMs);
  const afterUsd = after.reduce((sum, s) => sum + (s.costUsd ?? 0), 0);
  // A shared page leaves the costs out, and then nothing may be said about them.
  const hasCost = ordered.some((s) => s.costUsd !== undefined);
  const burnedUsd = ordered.reduce((sum, s) => sum + (s.costUsd ?? 0), 0);
  const burnedTokens = ordered.reduce((sum, s) => sum + tokens(s), 0);
  const afterTokens = after.reduce((sum, s) => sum + tokens(s), 0);

  const isTool = kind(failed) === "tool";
  const isModel = kind(failed) === "llm";
  // An agent starts before the steps inside it, so a later start alone does not mean a step came after the failure.
  const laterModel = after.some((s) => kind(s) === "llm");
  const earlierModel = [...ordered.slice(0, index)].reverse().find((s) => kind(s) === "llm");

  let sentence1: string;
  const differing = failedSteps.filter((step) => nameOf(step) !== nameOf(failedSteps[0]) || errorText(step) !== errorText(failedSteps[0]));
  const repeated = repeatedFailure(failedSteps);
  let generic = false;
  let limitStepId: string | undefined;
  const repeatedLead = Boolean(repeated) && differing.length > 0 && new Set(failedSteps.map(nameOf)).size > 1;
  if (repeated && repeatedLead) {
    const others = failedSteps.length - repeated.count;
    sentence1 = `\`${repeated.name}\` failed ${repeated.count} times with "${shortError(repeated.sample)}", and ${others} other step${others === 1 ? "" : "s"} failed.`;
  } else if (isTool && (failed.timedOut || /timed?[\s_-]?out|ETIMEDOUT/i.test(error))) {
    // A timed-out call may have been delivered, so the trace cannot say the data was missing.
    const outcome = needsReconciliation(failed) ? " Its outcome is unknown: it may have run." : "";
    sentence1 = `\`${name}\` timed out after ${duration(failed.latencyMs ?? 0)}.${outcome}`;
  } else if (isModel && /\b(401|403)\b|unauthorized|forbidden|invalid api key/i.test(error)) {
    sentence1 = `The call to ${modelOf(failed)} was rejected because the API key is missing or invalid, so the agent stopped at step ${n}.`;
  } else if (isModel && /\b429\b|rate[\s_-]?limit|too many requests/i.test(error)) {
    sentence1 = `${modelOf(failed)} rate-limited the agent at step ${n}${hasCost ? `; the retries that followed cost ${money(afterUsd)} and still failed` : ""}.`;
  } else if (earlierModel && /json|schema|parse|unexpected token/i.test(error)) {
    sentence1 = `${modelOf(earlierModel)} returned text your code couldn't parse, so \`${name}\` crashed on its output.`;
  } else if (isTool && loopCount(ordered, failed) >= 5) {
    sentence1 = `The agent looped on \`${name}\` ${loopCount(ordered, failed)} times with the same input, and never got past step ${n}.`;
  } else if (STEP_LIMIT.test(`${failed.errorType ?? ""} ${error}`)) {
    // The step limit span only reports the end. When the agent repeated one call before it, that call is the cause.
    // An agent starts before its own steps, so for an agent every step counts.
    const holdsSteps = ordered.some((s) => s.parentSpanId === failed.spanId);
    limitStepId = failed.spanId;
    const repeat = findRepeatedToolCalls((holdsSteps ? ordered.filter((s) => !s.errorType && !s.errorMessage) : ordered.slice(0, index)).map((s) => ({ ...s, input: s.input ?? undefined, output: s.output ?? undefined })))[0];
    const last = repeat ? ordered.findIndex((s) => s.spanId === repeat.spanIds[repeat.spanIds.length - 1]) : -1;
    if (repeat && last >= 0) {
      failed = ordered[last];
      n = last + 1;
      name = repeat.toolName;
      const result = (failed.output ?? "").trim();
      sentence1 = `The agent called \`${name}\` ${repeat.count} times with the same input and got ${result ? `\`${redactString(result.slice(0, 40))}\`` : "the same result"} each time, then stopped at its step limit.`;
    } else {
      sentence1 = "The agent hit its step limit without finishing.";
    }
  } else {
    generic = true;
    sentence1 = `Step ${n} (\`${name}\`) failed with "${shortError(failed, "unknown error", true)}".${laterModel ? " The model answered after this failure." : ""}`;
  }

  if (!repeatedLead) {
    if (generic && differing.length > 0) {
      const shown = failedSteps.slice(0, 3).map((step) => `${nameOf(step)} (${shortError(step)})`);
      const more = failedSteps.length > 3 ? `, and ${failedSteps.length - 3} more` : "";
      // A call that timed out may have run; the list alone would hide that.
      const unknown = failedSteps.find((step) => kind(step) === "tool" && (step.timedOut || /timed?[\s_-]?out|ETIMEDOUT/i.test(errorText(step))) && needsReconciliation(step));
      sentence1 = `${failedSteps.length} steps failed: ${shown.join(", ")}${more}.${unknown ? ` \`${nameOf(unknown)}\` may have run: its outcome is unknown.` : ""}`;
    } else if (!generic && differing.length > 0) {
      const shown = differing.slice(0, 2).map((step) => `${nameOf(step)} (${shortError(step)})`);
      sentence1 += ` Also failed: ${shown.join(", ")}${differing.length > 2 ? `, and ${differing.length - 2} more` : ""}.`;
    }
  }

  return {
    stepId: failed.spanId,
    limitStepId,
    stepIndex: n,
    totalSteps: ordered.length,
    stepName: name,
    sentence1,
    burnedUsd: run?.totalCostUsd ?? burnedUsd,
    burnedTokens,
    afterUsd,
    afterTokens,
  };
}

/** The tool that failed three or more times in one run, with one of its failures. */
function repeatedFailure(failedSteps: ExplainSpan[]) {
  const groups = new Map<string, ExplainSpan[]>();
  for (const step of failedSteps) groups.set(nameOf(step), [...(groups.get(nameOf(step)) ?? []), step]);
  const [name, steps] = [...groups.entries()].sort((a, b) => b[1].length - a[1].length)[0] ?? ["", []];
  return steps.length >= 3 ? { name, count: steps.length, sample: steps[0] } : null;
}

/** Python's SystemExit carries only the exit code as its message, which says nothing on its own. Empty for any other error. */
export function exitCodeText(errorType?: string, errorMessage?: string) {
  const code = errorType === "SystemExit" ? /^\s*(-?\d{1,10})\s*$/.exec(errorMessage ?? "")?.[1] : undefined;
  return code ? `the program stopped itself with exit code ${code}` : "";
}

/** The error text cut to 80 characters. Cut before redacting: the patterns are slow on very long text. */
function shortError(span: ExplainSpan, empty = "failed", keepTimeout = false) {
  if (!keepTimeout && (span.timedOut || /timed?[\s_-]?out|ETIMEDOUT/i.test(span.errorMessage || span.errorType || ""))) return "timed out";
  return exitCodeText(span.errorType, span.errorMessage) || redactString((span.errorMessage || span.errorType || empty).slice(0, 400)).slice(0, 80);
}

function loopCount(spans: ExplainSpan[], failed: ExplainSpan) {
  // Steps sent without their content all have the same empty input, so they say nothing about repeats.
  if (!failed.input) return 0;
  const key = nameOf(failed);
  return spans.filter((s) => kind(s) === "tool" && nameOf(s) === key && (s.input ?? "") === (failed.input ?? "")).length;
}
