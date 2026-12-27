/**
 * Shared rules for "did this call reach the other side?". Advice text and recovery detection both use them, so a
 * write that may have run is never treated as safe to repeat in one place and as recovered in another.
 */

// The request may have been delivered and processed even though the caller saw a failure.
const UNCERTAIN =
  /timed?[\s_-]?out|timeout|ETIMEDOUT|deadline[\s_-]?exceeded|\b(?:HTTP|status|code)[\s:/]*408\b|ECONNRESET|ECONNREFUSED|ECONNABORTED|EPIPE|EAI_AGAIN|\bENOTFOUND|getaddrinfo|socket hang up|connection[\s_-]*(?:was\s+)?(?:reset|refused|error|closed|lost|aborted|dropped|terminated)|(?:dis|un)connect(?:ed|ion)|could not reach|network (?:error|request failed)|fetch failed|failed to fetch|request aborted|stream (?:terminated|closed)|closed (?:the )?stream|\b(?:500|502|503|504|529)\b(?![\s-]*(?:tokens?|ms|requests?|bytes|char))|overloaded|service unavailable|bad gateway|gateway time-?out|internal server error|unknown outcome/i;

/** True when the error text means the call may have been delivered even though it failed or timed out. */
export function isUncertainDelivery(...evidence: Array<string | null | undefined>): boolean {
  return UNCERTAIN.test(evidence.filter(Boolean).join(" "));
}

/** The one definition of a recorded model span type, shared with the billing advice. */
export const MODEL_SPAN = /^(?:llm_call|llm|model_call|generation)$/i;
export const isModelSpanType = (spanType?: string | null): boolean => MODEL_SPAN.test((spanType ?? "").trim());

// A rejected setting ("timeout must be a positive number", "unexpected argument 'timeout'") names a timeout without being one.
export const TIMEOUT_WORDS = String.raw`timed[\s_-]?out|(?<!\binvalid )(?<!\b(?:argument|parameter|option|field|property|key):? ["'\x60]?)time[\s_-]?out(?!_?(?:ms|millis|secs?|seconds)\b|["'\x60]? (?:must|should|cannot|needs?|is (?:not|invalid|required))\b)|deadline[\s_-]?exceeded`;
const TIMEOUT = new RegExp(TIMEOUT_WORDS, "i");

/** The one timeout test for step advice: the flag, or timeout wording in the error type or message. */
export function isTimeoutEvidence(span: { errorType?: string | null; errorMessage?: string | null; timedOut?: boolean }): boolean {
  return !!span.timedOut || TIMEOUT.test(span.errorType ?? "") || TIMEOUT.test(span.errorMessage ?? "");
}

/**
 * Only a model call is known to leave nothing behind. A tool name is never evidence: get_or_create_payment and
 * check_and_charge start with a lookup verb and still move money, so every tool call stays a possible write.
 */
export function isModelCall(span: { spanType?: string | null }): boolean {
  return isModelSpanType(span.spanType);
}

/** A failed call whose delivery is uncertain and which may have changed something: repeating it needs a status check first. */
export function needsReconciliation(span: { spanType?: string | null; errorType?: string | null; errorMessage?: string | null; timedOut?: boolean }): boolean {
  if (isModelCall(span)) return false;
  return !!span.timedOut || isUncertainDelivery(span.errorType, span.errorMessage);
}
