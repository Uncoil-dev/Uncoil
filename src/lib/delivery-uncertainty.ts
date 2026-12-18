/**
 * Shared rules for "did this call reach the other side?". Advice text and recovery detection both use them, so a
 * write that may have run is never treated as safe to repeat in one place and as recovered in another.
 */

// The request may have been delivered and processed even though the caller saw a failure.
const UNCERTAIN =
  /timed?[\s_-]?out|timeout|ETIMEDOUT|deadline[\s_-]?exceeded|\b(?:HTTP|status|code)[\s:/]*408\b|ECONNRESET|ECONNREFUSED|ECONNABORTED|EPIPE|EAI_AGAIN|ENOTFOUND|getaddrinfo|socket hang up|connection[\s_-]*(?:was\s+)?(?:reset|refused|error|closed|lost|aborted|dropped|terminated)|(?:dis|un)connect(?:ed|ion)|could not reach|network (?:error|request failed)|fetch failed|failed to fetch|request aborted|stream (?:terminated|closed)|closed (?:the )?stream|\b(?:500|502|503|504|529)\b(?![\s-]*(?:tokens?|ms|requests?|bytes|char))|overloaded|service unavailable|bad gateway|gateway time-?out|internal server error|unknown outcome/i;

// Tool names that only look something up. Anything else may change state and is treated as a possible write.
const READ_ONLY = /^(?:get|list|read|search|find|lookup|look[\s_-]?up|fetch|query|describe|view|show|check|count|retrieve|load|select|head|peek|stat|ls|cat|grep|glob|web[\s_-]?search)(?:$|[\s_.:-]|(?=[A-Z]))/;

/** True when the error text means the call may have been delivered even though it failed or timed out. */
export function isUncertainDelivery(...evidence: Array<string | null | undefined>): boolean {
  return UNCERTAIN.test(evidence.filter(Boolean).join(" "));
}

/** True when the tool name starts with a lookup verb. Unnamed and unknown tools are not read-only. */
export function isReadOnlyTool(tool: string | null | undefined): boolean {
  const name = (tool ?? "").trim();
  return name.length > 0 && READ_ONLY.test(name);
}

/** A failed call whose delivery is uncertain and which may have changed something: repeating it needs a status check first. */
export function needsReconciliation(span: { toolName?: string | null; errorType?: string | null; errorMessage?: string | null; timedOut?: boolean }): boolean {
  if (isReadOnlyTool(span.toolName)) return false;
  return !!span.timedOut || isUncertainDelivery(span.errorType, span.errorMessage);
}
