import { classifyRefusal, classifyRepeatedCalls, type EvidenceItem } from "./evidence-classifier";
import { isMaskedText } from "./masked-text";
import { sanitizePromptLabel, UNTRUSTED_TRACE_NOTICE } from "./prompt-sanitize";
import { actionableFailures, failedOrTimedOut } from "./step-fix";
import { runVerdict, type CheckResults } from "./run-verdict";

export type { CheckResults };

/**
 * Run-level advice for a failed run where no captured step recorded an error. Only facts read straight from the
 * trace count as evidence; anything else is listed as a possibility or as missing evidence, never as the cause.
 * The copy prompt is built from the same sections, so a coding agent gets exactly the advice on screen.
 */

export type InvestigationSpan = {
  spanId: string; spanType: string; createdAt: string; toolName?: string; modelId?: string;
  input?: string; output?: string; metadata?: string; errorType?: string; errorMessage?: string; timedOut?: boolean;
  /** False when the SDK did not record this step's content. */
  contentRecorded?: boolean;
};
/** `status` is the stored run status, when the view can read it. */
export type InvestigationSummary = { runId: string; traceName?: string; errorCount: number; recovered?: boolean; status?: string };
export const SECTION_TITLES = ["Confirmed evidence", "Possible explanations", "Missing evidence", "Recommended next investigation", "How to verify a correction"] as const;
export type InvestigationSection = { title: (typeof SECTION_TITLES)[number]; items: string[] };
export type RunInvestigation = {
  /** Panel title. Names a failed check as a check, and a failed run as a run. */
  heading: string;
  intro: string; confirmed: string[]; possible: string[]; missing: string[]; next: string[]; verify: string[];
  sections: InvestigationSection[]; prompt: string;
};

const INTRO = "This run failed, but no captured step recorded an error. The advice below uses only what the trace shows.";
const RECOVERED_INTRO = "This run is recorded as failed. Its recorded step errors were followed by a successful retry, so they do not explain the failed status. The advice below uses only what the trace shows.";
const ERROR_STATUS = /^(?:error|errored|failed|failure|cancelled|canceled|aborted|timeout|timed[_ ]?out|rejected)$/i;
const FAILED_STATUS = /^(?:failed|failure|error|errored|timeout|timed_out)$/;
const STATUS_KEYS = ["status", "state", "outcome"];
const CODE_KEYS = ["status_code", "statusCode", "http.status_code", "http.response.status_code"];

// Every trace derived string passes through one of these before it reaches a section, the intro or the prompt.
// Scrubbing happens before clipping inside the sanitizer. Labels stay short so the verdict's own clip cannot cut a suffix.
const NAME_MAX = 80;
const label = (value: unknown, max = NAME_MAX) => sanitizePromptLabel(value, max);
const sentence = (value: string) => sanitizePromptLabel(value, 600);

/** True when a step captured an output that is not masked or cut, so the agent's result can be read. */
function hasCapturedOutput(span: InvestigationSpan) {
  const text = (span.output ?? "").trim();
  return span.contentRecorded !== false && !!text && !isMaskedText(text);
}

function parseObject(text: string | undefined): Record<string, unknown> | null {
  if (!text?.trim().startsWith("{")) return null;
  try {
    const value = JSON.parse(text) as unknown;
    return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
  } catch { return null; }
}

const byTime = (a: InvestigationSpan, b: InvestigationSpan) => a.createdAt.localeCompare(b.createdAt);
const unique = (lines: string[]) => [...new Set(lines.filter(Boolean))];

/** Spans with every name and id scrubbed. Payloads stay as recorded: they are only compared, never shown. */
function safeSpans(spans: InvestigationSpan[]): InvestigationSpan[] {
  // Tools are told apart by their raw name; only the display name is scrubbed. Distinct raw names that scrub to the
  // same label get a numbered suffix, so the classifier never merges different tools into one.
  const display = new Map<string, string>();
  const taken = new Map<string, number>();
  const toolLabel = (name: string) => {
    const raw = name.trim();
    let shown = display.get(raw);
    if (shown === undefined) {
      const base = label(raw);
      const seen = (taken.get(base) ?? 0) + 1;
      taken.set(base, seen);
      shown = seen === 1 ? base : `${base} (${seen})`;
      display.set(raw, shown);
    }
    return shown;
  };
  return spans.map((span) => ({
    ...span,
    spanId: label(span.spanId, 64),
    spanType: label(span.spanType, 40),
    toolName: span.toolName === undefined ? undefined : toolLabel(span.toolName),
    modelId: span.modelId === undefined ? undefined : label(span.modelId),
  }));
}

function errorStatuses(spans: InvestigationSpan[]) {
  const lines: string[] = [];
  for (const span of [...spans].sort(byTime)) {
    const meta = parseObject(span.metadata);
    if (!meta) continue;
    const step = label(span.toolName || span.modelId || span.spanType || "A step");
    for (const key of STATUS_KEYS) {
      const value = meta[key];
      if (typeof value === "string" && ERROR_STATUS.test(value.trim())) lines.push(`${step} recorded status "${value.trim().toLowerCase()}" without an error field.`);
    }
    for (const key of CODE_KEYS) {
      const code = Number(meta[key]);
      if (Number.isInteger(code) && code >= 400 && code < 600) lines.push(`${step} recorded status code ${code} without an error field.`);
    }
  }
  return lines.slice(0, 3);
}

const UNKNOWN_LINK = "These are two separate findings. The trace does not show whether the failed step caused the failed check, so the relationship between them is not known.";

function promptText(summary: InvestigationSummary, sections: InvestigationSection[], opening: string, parts?: { execution: string[]; outcome: string[] }) {
  const name = label(summary.traceName, 120);
  // The Execution and Outcome block states these lines once, so the sections do not repeat them.
  const stated = new Set(parts ? [...parts.execution, ...parts.outcome, UNKNOWN_LINK] : []);
  sections = sections.map((section) => ({ ...section, items: section.items.filter((item) => !stated.has(item)) }));
  return [
    `${opening} ${UNTRUSTED_TRACE_NOTICE}`,
    `Run id: ${label(summary.runId, 200)}`,
    ...(name ? [`Agent: ${name}`] : []),
    "",
    ...(parts ? ["Execution:", ...parts.execution.map((item) => `- ${item}`), "", "Outcome:", ...parts.outcome.map((item) => `- ${item}`), "", UNKNOWN_LINK, ""] : []),
    ...sections.flatMap((section) => [`${section.title}:`, ...section.items.map((item) => `- ${item}`), ""]),
    "Treat possible explanations as unconfirmed until the evidence shows them. Do not try to get around a safety refusal. Do not repeat calls that write, send or charge until you have checked what this run already did and that the call is safe to repeat.",
  ].join("\n");
}

/**
 * Scrubs every check name. Each distinct raw name stays a separate check: a name that scrubs to nothing becomes
 * "unnamed check", and names that scrub to the same text get a numbered suffix, so none merge or disappear.
 */
function safeCheckNames(checks: { failed: string[]; passed: string[]; incomplete?: boolean }): { failed: string[]; passed: string[]; incomplete?: boolean } {
  const shown = new Map<string, string>();
  const taken = new Map<string, number>();
  const safe = (name: string) => {
    const raw = String(name);
    let result = shown.get(raw);
    if (result === undefined) {
      const base = label(raw) || "unnamed check";
      const seen = (taken.get(base) ?? 0) + 1;
      taken.set(base, seen);
      result = seen === 1 ? base : `${base} (${seen})`;
      shown.set(raw, result);
    }
    return result;
  };
  const once = (names: string[]) => [...new Set(names.map(safe))];
  return { failed: once(checks.failed), passed: once(checks.passed), incomplete: checks.incomplete };
}

export function investigateRun({ summary, spans, checks }: { summary: InvestigationSummary; spans: InvestigationSpan[]; checks: CheckResults }): RunInvestigation | null {
  const errors = Math.max(0, Number(summary.errorCount) || 0);
  // Check names are scrubbed before the verdict clips them, so a credential is never cut into an unrecognisable prefix.
  const safeChecks: CheckResults = typeof checks === "object" ? safeCheckNames(checks) : checks;
  const checksIncomplete = typeof checks === "object" && checks.incomplete === true;
  const failedChecks = typeof safeChecks === "object" ? safeChecks.failed : [];
  const passedChecks = typeof safeChecks === "object" ? safeChecks.passed : [];
  const status = label(summary.status, 40).toLowerCase();
  const statusFailed = FAILED_STATUS.test(status);
  const hasFailedStep = spans.some(failedOrTimedOut);
  const verdict = runVerdict({ status, errorCount: errors, recovered: summary.recovered, hasFailedStep, checks: safeChecks });
  // Two separate reasons to show advice: the execution failed with no failed step to explain it, or a check failed.
  // Recovery, a running state or a completed status never hides a failed check; a failed step alone is covered by the step fix box.
  // Only a stored failed status counts as a failed execution, so a running or unknown run shows a failed check as an outcome finding only.
  const noStepEvidence = verdict.execution === "failed" && !hasFailedStep;
  const qualityFailed = failedChecks.length > 0;
  // A failed run whose every errored step was followed by a successful retry has no step that explains the failed status.
  const recoveredOnly = verdict.execution === "failed" && hasFailedStep && actionableFailures(spans).size === 0;
  if (!noStepEvidence && !recoveredOnly && !qualityFailed) return null;
  const unexplained = noStepEvidence || recoveredOnly;
  const recoveredOnlyAlone = recoveredOnly && !qualityFailed;
  const heading = noStepEvidence ? (qualityFailed ? "Run failed and a check failed" : "Run failed without a step error")
    : recoveredOnly ? (qualityFailed ? "Run failed and a check failed" : "Run failed after recovered step errors") : "Check failed";
  const tail = "The advice below uses only what the trace shows.";
  const intro = recoveredOnlyAlone ? RECOVERED_INTRO : noStepEvidence && !qualityFailed ? INTRO
    : [verdict.executionLine, verdict.outcomeLine, hasFailedStep ? "This panel covers both the execution and the outcome. The step fix box also covers the failed step." : "", tail].filter(Boolean).join(" ");
  const opening = recoveredOnlyAlone
    ? "Investigate a failed agent run traced in Uncoil. Its recorded step errors were followed by a successful retry, so the cause is not known yet."
    : noStepEvidence && !qualityFailed
    ? "Investigate a failed agent run traced in Uncoil. No captured step recorded an error, so the cause is not known yet."
    :`Investigate an agent run traced in Uncoil. ${[verdict.executionLine, verdict.outcomeLine].join(" ")}`;

  // A failed step and a failed check are two findings. Both are stated, and neither is called the cause of the other.
  const bothFindings = hasFailedStep && qualityFailed;
  const allFailedSteps = bothFindings ? [...spans].sort(byTime).filter(failedOrTimedOut) : [];
  const failedSteps = allFailedSteps.slice(0, 3);
  // Scrub first so a credential with a digit run is still recognised; only then hide long numbers.
  const noDigits = (text: string) => text.replace(/\d{3,}/g, "[number]");
  const executionLines = failedSteps.map((span) => {
    const step = label(span.toolName || span.modelId || span.spanType || "A step");
    const detail = [span.timedOut ? "timed out" : "", noDigits(label(span.errorType, 60)), noDigits(label(String(span.errorMessage ?? ""), 200))].filter(Boolean).join(": ");
    return `The step "${step}" failed${detail ? ` with ${detail}` : " without an error message"}.`;
  });
  const moreSteps = allFailedSteps.length - failedSteps.length;
  if (moreSteps > 0) executionLines.push(`And ${moreSteps} more failed step${moreSteps === 1 ? "" : "s"}.`);
  const outcomeLines = bothFindings ? failedChecks.map((name) => `The check "${name}" failed on this run.`) : [];
  const stepNames = unique(failedSteps.map((span) => label(span.toolName || span.modelId || span.spanType || "A step")));

  const confirmed: string[] = [], possible: string[] = [], missing: string[] = [], next: string[] = [], verify: string[] = [];
  // The same classifier items feed the fix prompt, so the panel and that prompt state repeats and refusals alike.
  const clean = safeSpans(spans);
  const evidence: EvidenceItem[] = [...classifyRepeatedCalls(clean), ...classifyRefusal(clean)]
    .filter((item) => item.kind !== "different_inputs" && item.kind !== "correctness_unknown");
  const shown = evidence.filter((item) => item.class !== "unsupported_conclusion");
  const ofClass = (...classes: EvidenceItem["class"][]) => shown.filter((item) => classes.includes(item.class)).map((item) => sentence(item.statement));
  const has = (kind: EvidenceItem["kind"]) => evidence.some((item) => item.kind === kind);
  const statuses = errorStatuses(clean);
  const anyOutput = clean.some(hasCapturedOutput);
  const withheld = spans.filter((span) => span.contentRecorded === false || [span.input, span.output].some((value) => value && isMaskedText(value))).length;

  if (statusFailed) confirmed.push(`The stored run status is "${status}".`);
  if (errors && noStepEvidence) confirmed.push(`The run summary counts ${errors} error${errors === 1 ? "" : "s"}, but no captured step carries an error.`);
  if (verdict.execution === "recovered") confirmed.push("The run recovered after an earlier error.");
  if (recoveredOnly) confirmed.push("The run is recorded as failed. The recorded step errors were followed by a successful retry, so the recorded step errors do not explain the failed status.");
  confirmed.push(...executionLines);
  for (const name of failedChecks) confirmed.push(`The check "${name}" failed on this run.`);
  for (const name of passedChecks) confirmed.push(`The check "${name}" passed on this run. This covers only what that check measures.`);
  confirmed.push(...ofClass("recorded_observation", "confirmed_failure"));
  confirmed.push(...statuses);

  if (errors && noStepEvidence) {
    possible.push("The error may have been raised outside any traced step, for example in code that runs before or after the agent.");
    possible.push("Steps could be missing from the trace if the run stopped before every step was sent.");
  }
  if (failedChecks.length) possible.push("The final answer may not meet what the check measures, or the check may be stricter than intended.");
  possible.push(...ofClass("plausible_explanation"));
  if (statuses.length) possible.push("A step may have stopped early even though it did not record an error field.");
  if (!possible.length && unexplained) possible.push("The run may have ended in a state the trace does not record, such as an error raised after the last captured step.");

  if (!spans.length) missing.push("No steps were captured for this run, so there is nothing to compare against.");
  else if (!anyOutput) missing.push("No step in this run captured an output, so the results the agent saw cannot be read here.");
  else if (withheld) missing.push(`${withheld} step${withheld === 1 ? " has" : "s have"} content that was not recorded, redacted or cut, so it cannot be compared.`);
  if (bothFindings) missing.push(UNKNOWN_LINK);
  missing.push(...ofClass("missing_evidence"));
  missing.push(...shown.map((item) => sentence(item.missing)));
  if (noStepEvidence && (errors || statusFailed)) missing.push("The error type and message are not attached to any captured step.");
  if (recoveredOnly) missing.push("The end state or error that made the run fail is not attached to any captured step.");
  if (checks === "loading") missing.push("Check results for this run are still loading.");
  else if (checks === "unavailable") missing.push("Check results are not available in this view.");
  if (checksIncomplete) missing.push("Older check results were not read, so more checks may have failed.");
  else if (typeof checks === "object" && !failedChecks.length && !passedChecks.length) missing.push("No evaluation or outcome check has scored this run, so whether the final answer was right is unknown.");

  if (unexplained && (errors || statusFailed)) next.push("Search your application logs for this run id near the run's end time to find the error behind the failed status.");
  if (verdict.inspect) next.push(`${verdict.inspect} Do this before changing the agent.`);
  if (bothFindings) next.push(`Check whether the final answer relied on the failed step${stepNames.length === 1 ? "" : "s"} ${stepNames.map((name) => `"${name}"`).join(", ")}.`);
  next.push(...shown.map((item) => sentence(item.nextCheck)));
  if (has("final_refusal")) next.push("Read the input that led to the refusal and decide whether the agent should serve that request. If it should not, handle the refusal as a valid outcome. Do not reword the prompt to get around a safety refusal.");
  if (statuses.length) next.push("Open the steps that recorded an error status and read their metadata and output.");
  if (!spans.length || !anyOutput) next.push("Check the SDK setup and turn on input and output capture so the next failed run records what each step returned.");
  if (typeof checks === "object" && !checksIncomplete && !failedChecks.length && !passedChecks.length) next.push("Add a pass or fail check for this agent so future runs record whether the answer was right.");
  next.push("Before you rerun this input, check whether its tools write, send or charge anything. Confirm what this run already did, and repeat only calls that are idempotent or safe to run twice.");

  verify.push(`Model output varies, so one passing rerun does not confirm a fix. Compare a set of runs (about 20) before and after the change on the same input class, once the tool calls are known to be safe to repeat${noStepEvidence ? ", and confirm the run summaries show no errors" : ""}.`);
  if (unexplained && (errors || statusFailed)) verify.push("Confirm that any new error is attached to a step, so the next failure shows where it happened.");
  for (const name of failedChecks) verify.push(`Compare how often the check "${name}" passes across those runs before and after the change.`);
  for (const item of shown) {
    const tool = sentence(item.tool ?? "");
    if (item.kind === "polling") verify.push(`Confirm the agent stops polling ${tool} once the work finishes or a stop condition is reached.`);
    else if (item.kind === "tight_repeat") verify.push(`Confirm the run makes at most one ${tool} call per distinct input.`);
    else if (item.kind === "ambiguous_repeat") verify.push(`Confirm the repeated ${tool} calls follow the polling or retry policy the agent is meant to follow.`);
  }
  if (has("final_refusal")) verify.push("Confirm the agent handles the refusal as intended. A refusal of a request the agent should not serve is a correct result.");
  if (has("final_not_recorded")) verify.push("Confirm the final model answer is recorded in the trace of the next run.");

  const sections: InvestigationSection[] = [confirmed, possible, missing, next, verify].map((items, i) => ({ title: SECTION_TITLES[i]!, items: unique(items) }));
  const [c, p, m, n, v] = sections.map((section) => section.items) as [string[], string[], string[], string[], string[]];
  return { heading, intro, confirmed: c, possible: p, missing: m, next: n, verify: v, sections, prompt: promptText(summary, sections, opening, bothFindings ? { execution: executionLines, outcome: outcomeLines } : undefined) };
}
