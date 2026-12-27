import { needsReconciliation } from "./delivery-uncertainty.ts";
import { suggestStepFix, type GroupFix } from "./error-group-fix.ts";
import { classifyRefusal, classifyRepeatedCalls, isWriteTool, type EvidenceKind } from "./evidence-classifier.ts";
import { endingFailure } from "./ending-failure.ts";
import { exitCodeText, explainFailure } from "./explain-failure.ts";
import { actionableFailures, recoveredFailures } from "./step-fix.ts";
import { requestOf, stepsBefore, toolNames } from "./fix-prompt-steps";
import { hideSecrets } from "./hide-secrets.ts";
import { sanitizePromptLabel, sanitizePromptText, UNTRUSTED_TRACE_NOTICE } from "./prompt-sanitize";
import { redactCredentials } from "./redaction.ts";
import { stepName } from "./trace-diff";
import type { SpanRow } from "./tinybird";

export type FixPromptSpan = Pick<SpanRow, "spanId" | "spanType" | "input" | "output" | "modelId" | "toolName" | "parentSpanId" | "errorType" | "errorMessage" | "createdAt"> &
  Partial<Pick<SpanRow, "timedOut" | "traceName" | "stackTrace">>;

/** Longest prompt we produce. With the notes and a normal run address added it still fits Claude Code's 5,000 character link whole. */
export const FIX_PROMPT_MAX_CHARS = 4200;
// Room kept for the steps before the failure when the other sections are long.
const STEPS_MIN_CHARS = 1300;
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
/** A finished prompt within `max` characters. Its data gives way first, so the instructions survive as long as they fit. */
function shortenPrompt(prompt: string, max: number): string {
  if (prompt.length <= max) return prompt;
  // Recorded text cannot start a heading, so a heading after a blank line is always one of ours.
  const sections = prompt.split(/\n\n(?=## )/).map((text, index) => ({ text, data: index > 0 && !/^## (?:What to do|What to check|How to)/.test(text) }));
  const fitted = fitSections(sections, max);
  return fitted.length <= max ? fitted : `${cut(fitted, max - 10)}… [cut]`;
}
// Runs after a fix before a verdict is possible. Keep in step with MIN_RUNS_AFTER in fix-check.ts.
const RUNS_BEFORE_VERDICT = 20;

/** Concrete checks for one failing step, built only from what the trace recorded and the matching rule's check. */
function howToCheck(failing: FixPromptSpan, loopSentence: boolean, ruleCheck?: string): string {
  // The framing sections are never cut, so the name repeated in them stays short.
  const name = label(stepName(failing), 120);
  const lines: string[] = [];
  if (needsReconciliation(failing)) {
    lines.push(`Before re-running, confirm the original ${name} call did not go through: check its status in the system it calls.`);
  }
  if (loopSentence) lines.push(`Confirm the run makes at most one ${name} call per distinct input.`);
  if (ruleCheck) lines.push(clean(ruleCheck));
  else if (!loopSentence) lines.push(`Repeat the same request with every call that changes data mocked, and let a mock refuse what the real call refused. Check that ${name} no longer fails and that the run now does what was asked: skipping ${name} would also hide the error.`);
  lines.push(`When the fix is live, save a note with the run id below: \`npx @uncoil.dev/sdk fix <run id> "what you changed"\`. This works in Python projects too. After ${RUNS_BEFORE_VERDICT} more runs, call \`check_fix\` with the same run id to compare the runs before and after it. It is one of the Uncoil trace tools: https://www.uncoil.dev/docs/coding-agent-trace-tool`);
  return lines.map((line) => `- ${line}`).join("\n");
}
/** The rule-based cause and fix for this error, when a rule matches. Nothing is guessed when none does. */
const ruleFixFor = (failing: FixPromptSpan): GroupFix | null =>
  suggestStepFix(failing);
// The rule's check goes under "How to check the fix" so the prompt states it once.
const likelyFix = (fix: GroupFix | null) => (fix ? `## Likely cause and fix\n${clean(fix.cause)} ${clean(fix.fix)}` : "");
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
 * and each field is cut short so the whole prompt stays under FIX_PROMPT_MAX_CHARS.
 * Returns null when the run has no failing step.
 */
export function buildFixPrompt(spans: FixPromptSpan[], selectedStepId?: string): string | null {
  const prepared = prepareFixPrompts(spans);
  return selectedStepId ? prepared.build(selectedStepId) : prepared.build();
}

/**
 * Does the sorting, failure and recovery analysis once, so many steps of one run can each get a prompt
 * without repeating that work. build() with no id covers the first unrecovered failure, or the step whose
 * error ended the run when that is a different error.
 */
export function prepareFixPrompts(spans: FixPromptSpan[]) {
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

  return {
    failures,
    build(selectedStepId?: string): string | null {
      const failing = selectedStepId ? (failures.has(selectedStepId) || selectedStepId === endingId ? byId.get(selectedStepId) : undefined) : main;
      if (!failing) return null;
      const isFirst = firstFailure === failing;
      const error = [failing.timedOut ? "Timed out" : undefined, failing.errorType, hideSecrets(failing.errorMessage ?? "")].filter(Boolean).join(": ") || "The step was marked as an error without a message.";
      const exit = exitCodeText(failing.errorType, failing.errorMessage);
      const whatBroke = explanation?.stepId === failing.spanId ? explanation.sentence1 : undefined;
      const fix = ruleFixFor(failing);
      const least = stepsBefore(ordered, failing, request, STEPS_MIN_CHARS);
      const sections = (hasSteps: boolean): Section[] => [
        { text: `A step reported an error. Check later steps for recovery before proposing a fix. ${UNTRUSTED_TRACE_NOTICE} Never replay writes. For a timed-out write, verify the original request status and idempotency guarantees first.` },
        { text: whatBroke ? `What broke: ${label(whatBroke)}` : "", data: true },
        { text: requestSection(root, request), data: true },
        {
          text: isFirst
            ? `## First failing step\n${label(stepName(failing))} (${label(failing.spanType)})\nStep id: ${label(failing.spanId, 80)}`
            : !selectedStepId
            ? `## Step that ended the run\n${label(stepName(failing))} (${label(failing.spanType)})\nStep id: ${label(failing.spanId, 80)}\nAn earlier step also failed, but the run went on after it. This prompt covers the error that ended the run.`
            : `## Selected failing step\n${label(stepName(failing))} (${label(failing.spanType)})\nStep id: ${label(failing.spanId, 80)}\nAn earlier step also failed. This prompt covers the selected step only.`,
          data: true,
        },
        { text: `## Error\n${data(error)}${exit ? ` (${exit})` : ""}`, data: true },
        { text: likelyFix(fix), data: true },
        { text: failing.input?.trim() ? `## Input to the failing step\n${data(failing.input)}` : "", data: true },
        { text: failing.stackTrace?.trim() ? `## Stack trace\n${data(failing.stackTrace, 800)}` : "", data: true },
        { text: `## Models used\n${label(models.join(", ")) || "none recorded"}`, data: true },
        { text: `## Tools used\n${label(tools.join(", ")) || "none recorded"}`, data: true },
        { text: `## What to do\n${hasSteps ? "Find where the failure started before changing anything. Check whether an earlier step gave this one a wrong, empty or missing value; if they all look right, start with the code that runs this step. Explain the root cause in one or two sentences, then make the smallest fix there and add" : "Locate the code that runs this step, explain the root cause in one or two sentences, then make the smallest fix and add"} a test that would have caught it.${shapeAdvice(whatBroke)} Values shown as [REDACTED_…] or [redacted] were hidden on purpose; do not try to recover them.` },
        { text: `## How to check the fix\n${howToCheck(failing, Boolean(whatBroke && /looped on|times with the same input/.test(whatBroke)), fix?.check)}` },
      ].filter((section) => section.text);

      if (!least) return fitSections(sections(false), FIX_PROMPT_MAX_CHARS);
      // The other sections give way until the steps have their minimum; the steps then use whatever is left.
      const rest = fitSections(sections(true), FIX_PROMPT_MAX_CHARS - least.length - SEPARATOR.length);
      const steps = stepsBefore(ordered, failing, request, FIX_PROMPT_MAX_CHARS - rest.length - SEPARATOR.length);
      if (!steps) return fitSections(sections(false), FIX_PROMPT_MAX_CHARS);
      const at = rest.indexOf(`${SEPARATOR}## Models used\n`);
      return `${rest.slice(0, at)}${SEPARATOR}${steps}${rest.slice(at)}`;
    },
  };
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
    { text: `The run was marked failed, but no step recorded an error. ${UNTRUSTED_TRACE_NOTICE} Never replay writes without verifying their outcome and idempotency first.` },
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

export type FixAgentLink = { id: "claude-code" | "cursor"; label: string; href: string };

/** Claude Code accepts at most 5,000 prompt characters in its link, and Cursor 10,000 URL characters. */
const CLAUDE_CODE_MAX_PROMPT = 5000;
const CURSOR_MAX_URL = 10_000;

/**
 * Links that open Claude Code or Cursor with the fix prompt typed in; the person still presses Enter.
 * The run's address and id always stay at the end, so an agent with the Uncoil MCP server can look
 * up single steps; when the prompt is too long for an app, its details are cut instead.
 */
/** The prompt plus the run's address, as plain text to paste into any coding agent. */
export function fixPromptText(prompt: string, run: { runId: string; url: string }) {
  return prompt + runSection(run);
}

// Says only what the MCP tools in src/app/(frontend)/api/mcp/route.ts return. Keep the two in step.
const runSection = (run: { runId: string; url: string }) =>
  `\n\n## The run in Uncoil\n${runUrlLabel(run.url)}\nRun id: ${runIdLabel(run.runId)}\nIf the Uncoil MCP tools are connected, get_run with this run id lists the run's steps in order, each with its step id, and marks the failed ones (fromStep reads on in a long run). get_span with this run id and a step id returns that step's input and output, each cut at 8 KB.`;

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

/** A GitHub owner/name slug, the form Claude Code's link accepts to open the person's own clone. */
const REPO_SLUG = /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/;
const LONE_SURROGATE = new RegExp("[\\uD800-\\uDBFF](?![\\uDC00-\\uDFFF])|(?<![\\uD800-\\uDBFF])[\\uDC00-\\uDFFF]", "g");
const UNKNOWN_FOLDER ="This session may have opened in your home folder. Before changing anything, move to the repository of the agent that failed, or ask me which one it is.\n\n";

export function fixAgentLinks(prompt: string, run: { runId: string; url: string; repo?: string }): FixAgentLink[] {
  const repo = run.repo && REPO_SLUG.test(run.repo) && !run.repo.includes("..") ? run.repo : "";
  const tail = runSection(run);
  const fit = (max: number) => `${shortenPrompt(prompt, max - tail.length)}${tail}`;
  // A lone surrogate in the prompt would make encodeURIComponent throw; drop it so a link is always produced.
  const encode = (text: string) => {
    try {
      return encodeURIComponent(text);
    } catch {
      return encodeURIComponent(text.replace(LONE_SURROGATE, ""));
    }
  };

  // With a repo, Claude Code opens the clone where the person last ran it; without one it starts in the home folder.
  const claude = repo
    ? `claude-cli://open?repo=${encodeURIComponent(repo)}&q=${encode(fit(CLAUDE_CODE_MAX_PROMPT))}`
    : `claude-cli://open?q=${encode(UNKNOWN_FOLDER + fit(CLAUDE_CODE_MAX_PROMPT - UNKNOWN_FOLDER.length))}`;
  let cursor = "";
  for (let max = FIX_PROMPT_MAX_CHARS + tail.length; max > tail.length; max -= 250) {
    cursor = `https://cursor.com/link/prompt?text=${encode(fit(max))}`;
    if (cursor.length <= CURSOR_MAX_URL) break;
  }
  return [
    { id: "claude-code", label: "Fix with Claude Code", href: claude },
    ...(cursor.length <= CURSOR_MAX_URL ? [{ id: "cursor" as const, label: "Fix in Cursor", href: cursor }] : []),
  ];
}
