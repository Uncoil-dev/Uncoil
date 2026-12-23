import { redactNumericParts } from "./diagnostic-tokens.ts";

// 21.11.2026 or 2026-11-21, and the hour when a time follows. A judge needs dates to see that an answer names the wrong one.
const DATE = /^(?:\d{1,2}([.-])\d{1,2}\1(?:19|20)\d{2}|(?:19|20)\d{2}-\d{2}-\d{2})(?: \d{1,2})?$/;

// A date beside a word about birth is personal. Before it: dateOfBirth": "1990-02-03", born on 3/2/1990, Geburtsdatum:\n03.02.1990. After it: 1990-02-03 (born).
const ANY_DATE = String.raw`(?<!\d)\d{1,4}[-/.]\d{1,2}[-/.]\d{1,4}(?!\d)`;
const BIRTH_WORD = String.raw`(?:birth[a-z]{0,20}|geburt[a-z]{0,20}|geboren|f(?:ø|o|oe|ö)dsels?[a-zøåö]{0,20}|nacimiento|nascimento|nascita|naissance|geboorte[a-z]{0,20}|(?<![a-z])(?:born|dob|født|född|geb\.|d\.o\.b|née? le)(?![a-zøåö]))`;
const BIRTH_THEN_DATE = new RegExp(`(${BIRTH_WORD}[^\\d\\n,;{}]{0,30}(?:\\n[ \\t"']{0,6})?)${ANY_DATE}`, "gi");
const DATE_THEN_BIRTH = new RegExp(`${ANY_DATE}([ a-z()]{0,20}${BIRTH_WORD})`, "gi");

/** Hides dates that stand beside a word about birth. */
export function maskBirthDates(value: string) {
  return value.replace(BIRTH_THEN_DATE, "$1[redacted-date]").replace(DATE_THEN_BIRTH, "[redacted-date]$1");
}

export function redactJudgeText(value: string) {
  const specific = maskBirthDates(value).replace(/(?<![A-Z0-9._%+-])[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[REDACTED_EMAIL]")
    .replace(/\b(?:sk|pk|api|token|secret)[_-][A-Za-z0-9._-]{12,}\b/gi, "[REDACTED_SECRET]");
  return redactNumericParts(specific, (part) => part
    .replace(/\b(?:\+?\d[\d .()-]{7,}\d)\b/g, (match) => DATE.test(match) ? match : "[REDACTED_PHONE]")
    .replace(/\b\d{3}[- ]?\d{2}[- ]?\d{4}\b/g, "[REDACTED_IDENTIFIER]"));
}
