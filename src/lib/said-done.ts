import { chatMessages, parsePayload, stepKind } from "@/components/dashboard/tracing/format";
import { isEmptyToolResult } from "@/components/dashboard/collapsible-payload.helpers";

export type DoneSpan = {
  spanId: string;
  spanType: string;
  createdAt: string;
  output?: string;
  /** The step errored (error span or an error type). */
  failed: boolean;
  /** False when the SDK withheld prompt and output content, so the output cannot be judged. */
  contentRecorded: boolean;
};
export type SaidDone = { spanId: string; claim: string };

const VERBS = "updated|created|sent|saved|deleted|fixed|added|booked|scheduled|submitted|deployed|written|changed|removed|cancelled|canceled|refunded";
// Past-tense completion statements. Offers ("I will update"), requests ("let me know when you're done") and
// negated attempts ("I couldn't update") do not match.
const CLAIMS = [
  new RegExp(`\\bI(?:'ve| have) (?:\\w+ )?(?:${VERBS})\\b`, "i"),
  new RegExp(`\\b(?:has|have) (?:been|now been) (?:${VERBS})\\b`, "i"),
  /\bsuccessfully\b/i,
  /\ball set(?=\s+now\b|\s*(?:[.!?\n]|$))/i,
  /\btask (?:is )?(?:done|complete|completed)\b/i,
  /^\s*done[.!]/i,
];
const NEGATED = /\b(?:couldn't|could not|can't|cannot|unable to|was unable|wasn't able|failed to|not able to)\b[^.!?\n]*$/i;

/** Step kinds that are never work: model calls, agent/root wrappers and error markers. */
const NOT_WORK = new Set(["llm", "agent", "root", "error"]);

/** The assistant's text: unwraps a JSON envelope (`content`, or the last message) and falls back to the raw text. */
function answerText(raw: string): string {
  const value = parsePayload(raw);
  if (typeof value === "string") return value;
  const messages = chatMessages(value);
  if (messages?.length) return messages[messages.length - 1].content;
  if (value && typeof value === "object" && typeof (value as { content?: unknown }).content === "string") return (value as { content: string }).content;
  return raw;
}

/** The short phrase in `text` that claims the work is finished, or null. */
export function findDoneClaim(text: string): string | null {
  const normalised = text.replace(/[\u2018\u2019]/g, "'");
  for (const pattern of CLAIMS) {
    const match = pattern.exec(normalised);
    if (!match) continue;
    const before = normalised.slice(0, match.index).split(/[.!?\n]/).pop() ?? "";
    if (NEGATED.test(before)) continue;
    return match[0].trim();
  }
  return null;
}

/**
 * Flags a run whose final answer claims completion although it tried tools and none succeeded with a result.
 * Work is any step that is not an LLM call, agent/root wrapper or error marker (tool, function, retrieval and
 * unknown types such as `mcp_call`). A run that never tried any work is not flagged. The final answer is the
 * latest LLM step with output. Returns null when that step failed, when content was not recorded on it or on
 * any work step (the run cannot be judged), or when a work step succeeded.
 */
export function findSaidDoneDidNothing(spans: DoneSpan[]): SaidDone | null {
  const time = (span: DoneSpan) => { const t = Date.parse(span.createdAt); return Number.isNaN(t) ? 0 : t; };
  const final = spans
    .map((span, index) => ({ span, index }))
    .filter(({ span }) => stepKind(span.spanType) === "llm" && span.output?.trim())
    .sort((a, b) => time(a.span) - time(b.span) || a.index - b.index)
    .at(-1)?.span;
  if (!final || final.failed || !final.contentRecorded) return null;
  const claim = findDoneClaim(answerText(final.output ?? ""));
  if (!claim) return null;
  const work = spans.filter((span) => !NOT_WORK.has(stepKind(span.spanType)));
  if (work.length === 0) return null;
  if (work.some((step) => !step.contentRecorded)) return null;
  if (work.some((step) => !step.failed && !isEmptyToolResult(step.output))) return null;
  return { spanId: final.spanId, claim };
}
