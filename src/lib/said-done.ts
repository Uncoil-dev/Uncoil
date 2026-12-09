import { stepKind } from "@/components/dashboard/tracing/format";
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
  /\ball set\b/i,
  /\btask (?:is )?(?:done|complete|completed)\b/i,
  /^\s*done[.!]/i,
];
const NEGATED = /\b(?:couldn't|could not|can't|cannot|unable to|was unable|wasn't able|failed to|not able to)\b[^.!?\n]*$/i;

/** The short phrase in `text` that claims the work is finished, or null. */
export function findDoneClaim(text: string): string | null {
  for (const pattern of CLAIMS) {
    const match = pattern.exec(text);
    if (!match) continue;
    const before = text.slice(0, match.index).split(/[.!?\n]/).pop() ?? "";
    if (NEGATED.test(before)) continue;
    return match[0].trim();
  }
  return null;
}

/**
 * Flags a run whose final answer claims completion although no tool step succeeded with a result.
 * The final answer is the latest LLM step with output. Returns null when that step failed, when content was
 * not recorded on it or on any tool step (the run cannot be judged), or when a tool step succeeded.
 */
export function findSaidDoneDidNothing(spans: DoneSpan[]): SaidDone | null {
  const final = spans
    .filter((span) => stepKind(span.spanType) === "llm" && span.output?.trim())
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .at(-1);
  if (!final || final.failed || !final.contentRecorded) return null;
  const claim = findDoneClaim(final.output ?? "");
  if (!claim) return null;
  const tools = spans.filter((span) => stepKind(span.spanType) === "tool");
  if (tools.some((tool) => !tool.contentRecorded)) return null;
  if (tools.some((tool) => !tool.failed && !isEmptyToolResult(tool.output))) return null;
  return { spanId: final.spanId, claim };
}
