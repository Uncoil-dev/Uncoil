import { redactNumericParts } from "./diagnostic-tokens.ts";

export function redactJudgeText(value: string) {
  const specific = value.replace(/(?<![A-Z0-9._%+-])[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[REDACTED_EMAIL]")
    .replace(/\b(?:sk|pk|api|token|secret)[_-][A-Za-z0-9._-]{12,}\b/gi, "[REDACTED_SECRET]");
  return redactNumericParts(specific, (part) => part
    .replace(/\b(?:\+?\d[\d .()-]{7,}\d)\b/g, "[REDACTED_PHONE]")
    .replace(/\b\d{3}[- ]?\d{2}[- ]?\d{4}\b/g, "[REDACTED_IDENTIFIER]"));
}
