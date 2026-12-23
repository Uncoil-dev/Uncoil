import { redactNumericParts } from "./diagnostic-tokens.ts";

// 21.11.2026 or 2026-11-21, and the hour when a time follows. A judge needs dates to see that an answer names the wrong one.
const DATE = /^(?:\d{1,2}([.-])\d{1,2}\1(?:19|20)\d{2}|(?:19|20)\d{2}-\d{2}-\d{2})(?: \d{1,2})?$/;

export function redactJudgeText(value: string) {
  const specific = value.replace(/(?<![A-Z0-9._%+-])[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[REDACTED_EMAIL]")
    .replace(/\b(?:sk|pk|api|token|secret)[_-][A-Za-z0-9._-]{12,}\b/gi, "[REDACTED_SECRET]");
  return redactNumericParts(specific, (part) => part
    .replace(/\b(?:\+?\d[\d .()-]{7,}\d)\b/g, (match) => DATE.test(match) ? match : "[REDACTED_PHONE]")
    .replace(/\b\d{3}[- ]?\d{2}[- ]?\d{4}\b/g, "[REDACTED_IDENTIFIER]"));
}
