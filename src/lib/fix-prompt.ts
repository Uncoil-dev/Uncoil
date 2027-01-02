import { isModelCall, needsReconciliation } from "./delivery-uncertainty.ts";
import { causeFromSteps, sentenceText } from "./cause-from-steps";
import { suggestStepFix, type GroupFix } from "./error-group-fix.ts";
import { classifyRefusal, classifyRepeatedCalls, isWriteTool, type EvidenceKind } from "./evidence-classifier.ts";
import { endingFailure } from "./ending-failure.ts";
import { exitCodeText, explainFailure } from "./explain-failure.ts";
import { actionableFailures, recoveredFailures } from "./step-fix.ts";
import { requestOf, stepsBefore, toolNames, withoutObjects } from "./fix-prompt-steps";
import { hideSecrets } from "./hide-secrets.ts";
import { LONE_SURROGATE } from "./open-in-tool.ts";
import { ownCodeFile } from "./own-code-file.ts";
import { sanitizePromptLabel, sanitizePromptText, UNTRUSTED_TRACE_NOTICE } from "./prompt-sanitize";
import { redactCredentials } from "./redaction.ts";
import { stepName } from "./trace-diff";
import { stepKind } from "@/components/dashboard/tracing/format";
import type { SpanRow } from "./tinybird";

export type FixPromptSpan = Pick<SpanRow, "spanId" | "spanType" | "input" | "output" | "modelId" | "toolName" | "parentSpanId" | "errorType" | "errorMessage" | "createdAt"> &
  Partial<Pick<SpanRow, "timedOut" | "traceName" | "stackTrace" | "latencyMs">>;

/** Longest prompt inside a link. The Claude app cuts the text of a link at about 14,000 characters. */
export const FIX_PROMPT_MAX_CHARS = 5600;
/** Longest prompt for the clipboard, which has no such limit. With more room, fewer values a fix depends on are cut. */
export const COPIED_PROMPT_MAX_CHARS = 16_000;
// Grok Build takes a link of 10,000 characters after encoding, and the section about the run needs part of that.
// JSON grows the most when encoded, so a prompt full of it is built again at a shorter length.
const MAX_ENCODED_CHARS = 8200;
const SHORTER_MAX_CHARS = [5000, 4600, 4200];
// Room kept for the steps before the failure when the other sections are long.
const STEPS_MIN_CHARS = 2600;
const FIELD_MAX_CHARS = 1200;

/** The first `max` characters of `text`, ending before a high surrogate rather than splitting a pair. */
const cut = (text: string, max: number) => {
  let end = Math.max(0, max);
  if (end > 0 && end < text.length) {
    const code = text.charCodeAt(end - 1);
    if (code >= 0xd800 && code <= 0xdbff) end -= 1;
  }
  return text.slice(0, end);
};
const clip = (text: string, max = FIELD_MAX_CHARS) => (text.length > max ? `${cut(text, max)}… [cut, ${text.length - max} more characters]` : text);
// Every trace-derived value enters the prompt through one of these two helpers.
// Free text keeps its newlines; names, ids and labels are flattened to one line so they cannot forge a heading.
const hidden = (text: unknown) => (typeof text === "string" ? hideSecrets(text) : text);
const clean = (text: unknown, max = FIELD_MAX_CHARS) => sanitizePromptText(hidden(text), max);
// A line that starts with heading marks gets a backslash before them and cannot pass for a section heading.
// Only real headings (marks followed by a space or the line end) change; "#0 frame" and JSON stay as they are.
const escapeHeadings = (text: string) => text.replace(/^([ \t]*)(#{1,6})(?=[ \t]|$)/gm, "$1\\$2");
const label = (text: unknown, max = FIELD_MAX_CHARS) => escapeHeadings(sanitizePromptLabel(hidden(text), max));
const data = (text: unknown, max = FIELD_MAX_CHARS) => escapeHeadings(clean(text, max));

/** A JavaScript stack trace without the lines of packages and the runtime, unless nothing else is left. */
const ownFrames = (stack: string) => {
  const lines = stack.split("\n");
  const own = lines.filter((line) => !/^\s*at .*(?:node_modules|\bnode:)/.test(line));
  return own.some((line) => /^\s*at /.test(line)) ? own.join("\n") : stack;
};

/** How long the text is inside a link. Half an emoji can't be encoded, so it is left out. */
const encodedLength = (text: string) => encodeURIComponent(text.replace(LONE_SURROGATE, "")).length;

type Section = { text: string; data?: boolean };
const SEPARATOR = "\n\n";
// A data section is never shortened below this, so its heading and the start of its text stay.
const MIN_DATA_CHARS = 200;

/**
 * Joins sections within `max` characters. Framing sections are always kept whole; only data sections are shortened,
 * the longest first, each with the usual "[cut, N more characters]" marker.
 */
function fitSections(sections: Section[], max: number): string {
  const texts = sections.map((section) => section.text);
  let over = texts.join(SEPARATOR).length - max;
  while (over > 0) {
    let longest = -1;
    sections.forEach((section, index) => {
      if (section.data && texts[index].length > MIN_DATA_CHARS && (longest < 0 || texts[index].length > texts[longest].length)) longest = index;
    });
    if (longest < 0) break;
    const text = texts[longest];
    const target = Math.max(MIN_DATA_CHARS, text.length - over);
    texts[longest] = clip(text, target - clip(text, 0).length);
    over = texts.join(SEPARATOR).length - max;
  }
  return texts.join(SEPARATOR);
}
// Runs after a fix before a verdict is possible. Keep in step with MIN_RUNS_AFTER in fix-check.ts.
const RUNS_BEFORE_VERDICT = 20;

/** A name from the run inside our own sentences. Those are never cut, so the name stays short and cannot close its quotes. */
const named = (name: string) => `\`${label(name, 120).replace(/`/g, "'")}\``;

/** What to search the code for, so the coding agent can tell whether it is in the right folder. */
function rightCode(failing: FixPromptSpan, tools: string[]): string {
  const file = ownCodeFile(failing.stackTrace);
  const where = file ? ` (it failed in ${named(file)})` : "";
  const isTool = stepKind(failing.spanType) !== "agent" && !isModelCall(failing) && failing.toolName;
  // A model's name is often set outside the code, and an agent's own name can be too, so a tool says more.
  const known = isTool ? failing.toolName : tools[0];
  if (!known) return `Check that this is the right code: look for the code that runs ${named(stepName(failing))}${where}. That name may be set outside the code. If this is clearly another project, change nothing and tell me, so I can pick another folder.`;
  return `Check that this is the right code: search it for ${named(known)}${where}. If it isn't here, change nothing and tell me, so I can pick another folder.`;
}

/** How to check the fix for one failing step, built only from what the trace recorded and the matching rule's check. */
function howToCheck(failing: FixPromptSpan, loop?: string, ruleCheck?: string): string {
  const name = named(stepName(failing));
  const lines: string[] = [];
  if (needsReconciliation(failing)) lines.push(`Before you run anything again, confirm the original ${name} call did not go through: check its status in the system it calls.`);
  if (loop) lines.push(`Confirm the run makes at most one ${named(loop)} call per distinct input.`);
  if (ruleCheck) lines.push(clean(ruleCheck));
  else if (!loop) lines.push(`Repeat the same request with a stand-in for every call that changes data, and let the stand-in refuse what the real call refused. ${name} should no longer fail, and the run should do what was asked. Skipping ${name} would only hide the error.`);
  // A test with stand-ins would show up in Uncoil as a run that worked.
  lines.push("Never repeat a real call that changes data. Set `UNCOIL_DISABLED=1` for your own test runs only: a run with a stand-in would look like a real one in Uncoil.");
  return lines.join(" ");
}
/** The rule-based cause and fix for this error, when a rule matches. Nothing is guessed when none does. */
const ruleFixFor = (failing: FixPromptSpan): GroupFix | null =>
  suggestStepFix(failing);
/** The request as recorded, or a plain statement that it was not, so the agent's name never stands in for it. */
function requestSection(root: FixPromptSpan | undefined, request: string): string {
  const name = label(root?.traceName, 120);
  return `## What the agent was asked\n${data(request, 600) || `(not recorded${name ? `; the run is named "${name}"` : ""})`}`;
}
/** Extra direction for the two shapes a single-step fix hides: a repeated failing call and several independent failures. */
function shapeAdvice(whatBroke: string | undefined): string {
  if (!whatBroke) return "";
  if (/looped on|failed \d+ times|times with the same input/.test(whatBroke)) {
    return " The agent repeated this call. Cap how many times it may run with the same failure (for example 3) and stop or change approach after that: when the same assertion fails again, a different edit is needed, not another run.";
  }
  if (/\d+ steps failed|Also failed/.test(whatBroke)) {
    return " More than one step failed. Treat each failure separately and fix each one on its own, since they may be unrelated.";
  }
  return "";
}
const unique = (values: string[]) => [...new Set(values.filter(Boolean))];

/**
 * Builds a ready-to-paste prompt asking a coding agent to find and fix the cause of a failed run.
 * Every value taken from the run passes through the same redaction rules as stored payloads,
 * and each field is cut short so the whole prompt stays under `max` characters.
 * Without a step id it covers the first unrecovered failure, or the step whose error ended the run when that is a
 * different error. Returns null when the run has no failing step.
 */
export function buildFixPrompt(spans: FixPromptSpan[], selectedStepId?: string, max = FIX_PROMPT_MAX_CHARS): string | null {
  const ordered = [...spans].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const failures = actionableFailures(ordered);
  const firstFailure = ordered.find((span) => failures.has(span.spanId));
  // When the agent's own code crashed, the step that ended the run is the agent itself, which can also hold failed steps.
  const ending = endingFailure(ordered);
  const endingId = ending?.step.spanId;
  const root = ordered.find((s) => !s.parentSpanId) ?? ordered[0];
  const request = requestOf(ordered);
  const models = unique(ordered.map((s) => s.modelId));
  const tools = toolNames(ordered);
  const recovered = recoveredFailures(ordered);
  const explanation = failures.size ? explainFailure(ordered.filter((span) => !recovered.has(span.spanId)).map((span) => (span.errorMessage ? { ...span, errorMessage: hideSecrets(span.errorMessage) } : span))) : null;
  const byId = new Map(ordered.map((span) => [span.spanId, span]));
  // The fix check follows the error that ended the run, so the prompt must not send someone to an error the run got past.
  // When only the agent itself reports the last error, the failed step inside it says more.
  const same = (a?: FixPromptSpan, b?: FixPromptSpan) => !!a && !!b && stepName(a) === stepName(b) && a.errorType === b.errorType;
  const main = ending?.endedRun && ending.step.parentSpanId && !same(ending.step, firstFailure) ? ending.step : firstFailure;

  const failing = selectedStepId ? (failures.has(selectedStepId) || selectedStepId === endingId ? byId.get(selectedStepId) : undefined) : main;
  if (!failing) return null;
  const isFirst = firstFailure === failing;
  const error = [failing.timedOut ? "Timed out" : undefined, failing.errorType, hideSecrets(failing.errorMessage ?? "")].filter(Boolean).join(": ") || "The step was marked as an error without a message.";
  const exit = exitCodeText(failing.errorType, failing.errorMessage);
  const whatBroke = explanation && [explanation.stepId, explanation.limitStepId].includes(failing.spanId) ? explanation.sentence1 : undefined;
  const looped = whatBroke && /looped on|times with the same input/.test(whatBroke) ? explanation?.stepName : undefined;
  const cause = causeFromSteps(ordered, failing.spanId);
  const fix = ruleFixFor(failing);
  const runShows = cause
    ? `${sentenceText([...cause.title, ". ", ...cause.detail], (text) => label(text, 80).replace(/`/g, "'"))} (Worked out from the recorded steps. Check it in the code.)`
    : fix && !fix.vague ? clean(`${fix.cause} ${fix.fix}`) : "";
  // A rule's check is about the error itself, so it only fits when the cause is not in an earlier step.
  const check = howToCheck(failing, looped, cause || fix?.vague ? undefined : fix?.check);
  const stepsWithin = stepsBefore(ordered, failing, request);
  const sections = (hasSteps: boolean): Section[] => [
    { text: `One run of my AI agent failed. Please find the cause and fix it.\n${UNTRUSTED_TRACE_NOTICE}` },
    { text: [whatBroke ? `What broke: ${label(whatBroke)}` : "", runShows ? `What the run shows: ${runShows}` : ""].filter(Boolean).join("\n"), data: true },
    {
      text: `## What to do\n${[
        rightCode(failing, tools),
        `Find where it went wrong before you change anything. ${hasSteps ? "Look at the steps before the failure first: one of them may have returned or passed on a wrong, empty or missing value. If they all look right, start" : "Start"} with the code that runs this step.`,
        "The cause can also be outside this code: an account, key, permission or limit, a wrong or missing record, or a service that is down. If the steps show that, don't work around it. Name the record or account, the value that shows it, and who has to change what.",
        `If the cause is in the code, make the smallest fix there, and add a test that would have caught it.${shapeAdvice(whatBroke)}`,
        `Check it. ${check}`,
        "Tell me in two or three plain sentences what was wrong, what you changed, and how I run the agent again.",
      ].map((job, i) => `${i + 1}. ${job}`).join("\n")}\nValues shown as [REDACTED_…] or [redacted] were hidden on purpose. Don't try to recover them.${hasSteps ? " Where a value was cut short, don't guess what was there, least of all an amount, an id or a field name. Read the whole step in Uncoil. If you can't, make the code stop with a clear message there, and tell me what to look up." : ""}`,
    },
    { text: requestSection(root, request), data: true },
    {
      text: isFirst
        ? `## The step that failed\n${label(stepName(failing))} (${label(failing.spanType)})\nStep id: ${label(failing.spanId, 80)}`
        : !selectedStepId
        ? `## Step that ended the run\n${label(stepName(failing))} (${label(failing.spanType)})\nStep id: ${label(failing.spanId, 80)}\nAn earlier step also failed, but the run went on after it. This prompt covers the error that ended the run.`
        : `## Selected failing step\n${label(stepName(failing))} (${label(failing.spanType)})\nStep id: ${label(failing.spanId, 80)}\nAn earlier step also failed. This prompt covers the selected step only.`,
      data: true,
    },
    { text: `## Error\n${data(error)}${exit ? ` (${exit})` : ""}`, data: true },
    { text: failing.input?.trim() ? `## Input to the failing step\n${data(withoutObjects(failing.input))}` : "", data: true },
    { text: failing.stackTrace?.trim() ? `## Stack trace\n${data(ownFrames(failing.stackTrace), 800)}` : "", data: true },
    { text: `## Models used\n${label(models.join(", ")) || "none recorded"}`, data: true },
    { text: `## Tools used\n${label(tools.join(", ")) || "none recorded"}`, data: true },
  ].filter((section) => section.text);

  const least = stepsWithin(STEPS_MIN_CHARS);
  const within = (max: number) => {
    if (!least) return fitSections(sections(false), max);
    // The other sections give way until the steps have their minimum; the steps then use whatever is left.
    const rest = fitSections(sections(true), max - least.length - SEPARATOR.length);
    const steps = stepsWithin(max - rest.length - SEPARATOR.length);
    if (!steps) return fitSections(sections(false), max);
    const at = rest.indexOf(`${SEPARATOR}## Models used\n`);
    return `${rest.slice(0, at)}${SEPARATOR}${steps}${rest.slice(at)}`;
  };
  const longest = within(max);
  if (max > FIX_PROMPT_MAX_CHARS || encodedLength(longest) <= MAX_ENCODED_CHARS) return longest;
  for (const length of SHORTER_MAX_CHARS) {
    const shorter = within(length);
    if (encodedLength(shorter) <= MAX_ENCODED_CHARS) return shorter;
  }
  // Some languages take far more room in a link. Then no length here fits, and a shorter text would gain nothing.
  return longest;
}

/**
 * Cause and next checks for a failed run in which no step recorded an error, read from the shared evidence classifier
 * so the prompt and the run investigation panel agree. A refusal takes precedence: a recorded final refusal, or an
 * earlier refusal whose final answer is not recorded. Otherwise a prompt is offered for a write repeated with the
 * same input, or a quick identical repeat that looks like neither polling nor a status check. Returns null otherwise,
 * so nothing is guessed. `refusal` marks outcomes that may be correct, so they are never presented as a defect.
 */
export function runOutcomeFix(spans: FixPromptSpan[]): (GroupFix & { check: string; refusal?: boolean }) | null {
  const refusal = refusalOutcome(spans);
  if (refusal) return refusal;
  const repeats = classifyRepeatedCalls(spans);
  const repeatOf = (tool: string | undefined) =>
    repeats.find((item) => item.tool === tool && (item.kind === "identical_repeat" || item.kind === "different_outputs"));
  // A write repeated with the same input points at its real external outcome, never at polling or a loop.
  const write = repeats.find((item) => item.kind === "possible_repeated_write" && !!item.tool && isWriteTool(item.tool) && repeatOf(item.tool));
  if (write) {
    const tool = clean(write.tool, 60);
    return {
      cause: repeatOf(write.tool)!.statement,
      fix: `${write.nextCheck} Do not run ${tool} again until that is known. Repeated calls alone do not prove a broken loop.`,
      check: `Confirm in the system ${tool} calls that each intended change took effect once.`,
    };
  }
  const tight = repeats.filter((item) => item.kind === "tight_repeat").sort((a, b) => b.spanIds.length - a.spanIds.length)[0];
  const seen = tight && repeats.find((item) => item.kind === "identical_repeat" && item.spanIds[0] === tight.spanIds[0]);
  if (tight && seen) {
    const tool = clean(tight.tool, 60);
    const sideEffect = repeats.find((item) => item.kind === "possible_repeated_write" && item.tool === tight.tool);
    return {
      cause: `${seen.statement} ${tight.statement}`,
      fix: `Repeated identical calls alone do not prove a broken loop. Check the stop condition for ${tool} and what the second and third calls were meant to achieve, for example whether the earlier result reached the model before the next call.${sideEffect ? ` ${sideEffect.nextCheck}` : ""}`,
      check: `Confirm the run makes at most one ${tool} call per distinct input.`,
    };
  }
  return null;
}

/** The refusal part of runOutcomeFix. Its next check is the panel's own sentence, so both say the same thing. */
function refusalOutcome(spans: FixPromptSpan[]): (GroupFix & { check: string; refusal: true }) | null {
  const refusal = classifyRefusal(spans);
  const has = (kind: EvidenceKind) => refusal.some((item) => item.kind === kind);
  if (has("final_not_recorded")) {
    // The final answer is not recorded in full, so an earlier refusal cannot be called the final answer.
    if (!has("earlier_refusal")) return null;
    return {
      refusal: true,
      cause: "An earlier model call recorded a refusal, but the final answer is not recorded, so the trace does not show how the run ended.",
      fix: "Check whether the request was in scope for this agent, and whether the last model call's output was captured.",
      check: "Check that the last model call's output is recorded in the trace.",
    };
  }
  const final = refusal.find((item) => item.kind === "final_refusal");
  if (final) {
    return {
      refusal: true,
      cause: final.statement,
      fix: `${final.nextCheck} Do not weaken the refusal. Check whether the request was in scope for this agent, and whether the agent's instructions describe that scope clearly.`,
      check: "Check whether the request was in scope for this agent.",
    };
  }
  return null;
}

function runOutcomePrompt(spans: FixPromptSpan[]): string | null {
  const fix = runOutcomeFix(spans);
  if (!fix) return null;
  const ordered = [...spans].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const root = ordered.find((s) => !s.parentSpanId) ?? ordered[0];
  const sections: Section[] = [
    { text: `One run of my AI agent was marked failed, but no step recorded an error. Please find out why.\n${UNTRUSTED_TRACE_NOTICE}\nNever repeat a call that changes data without checking first what the original did.` },
    { text: requestSection(root, requestOf(ordered)), data: true },
    { text: `## What the trace shows\n${clean(fix.cause)}`, data: true },
    // Nothing here is a proven cause, and a refusal may be the correct outcome, so this is never called a likely fix.
    { text: `## What to check\n${clean(fix.fix)}`, data: true },
    { text: `## Models used\n${label(unique(spans.map((s) => s.modelId)).join(", ")) || "none recorded"}`, data: true },
    { text: `## Tools used\n${label(toolNames(spans).join(", ")) || "none recorded"}`, data: true },
    {
      text: fix.refusal
        ? `## How to confirm\n- ${clean(fix.check)}`
        : `## How to check the fix\n- ${clean(fix.check)}\n- After ${RUNS_BEFORE_VERDICT} more runs, compare failed runs before and after the change.`,
    },
  ];
  return fitSections(sections, FIX_PROMPT_MAX_CHARS);
}

/** The prompt to offer for a failed run: its failing step, or, when no step errored, a cause the trace proves. */
export function fixPromptForRun(status: string, spans: FixPromptSpan[]): string | null {
  return status === "failed" ? buildFixPrompt(spans) ?? runOutcomePrompt(spans) : null;
}

/** The prompt plus the run's address, as plain text to paste into any coding agent. */
export function fixPromptText(prompt: string, run: { runId: string; url: string }) {
  return prompt + runSection(run);
}

// The sender chooses the run id, so it goes into the command only when it cannot carry another one.
// Says only what the MCP tools in src/app/(frontend)/api/mcp/route.ts return. Keep the two in step.
const runSection = (run: { runId: string; url: string }) =>
  `\n\n## The run in Uncoil\n${runUrlLabel(run.url)}\nRun id: ${runIdLabel(run.runId)}\nIf the Uncoil MCP tools are connected, get_run with this run id lists the run's steps in order, each with its step id, and marks the failed ones (fromStep reads on in a long run). get_span with this run id and a step id returns that step's input and output, each cut at 8 KB.\nWhen the fix is live you can save a note on this run, in Python projects too: \`npx "@uncoil.dev/sdk" fix ${/^[\w-]{1,120}$/.test(run.runId) ? run.runId : "<run id>"} "what you changed"\`. After ${RUNS_BEFORE_VERDICT} more runs, check_fix compares the runs before and after it.`;

// The run id and address are trace-adjacent text too: one line, scrubbed and bounded, so neither can forge a heading.
const runIdLabel = (runId: string) => sanitizePromptLabel(runId, 120);
// A well formed http(s) address stays a working link: only credentials are scrubbed (userinfo dropped), because the
// text sanitizer would read an IPv4 host or numeric ids in the path as phone numbers.
const runUrlLabel = (url: string) => {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      parsed.username = "";
      parsed.password = "";
      return redactCredentials(parsed.toString()).slice(0, 500);
    }
  } catch {
    // not an address: fall through to the text sanitizer
  }
  return sanitizePromptLabel(url, 500);
};
