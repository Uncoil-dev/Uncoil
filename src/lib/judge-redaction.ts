import { redactNumericParts } from "./diagnostic-tokens.ts";

const YEAR_FIRST = String.raw`(?:19|20)\d{2}([-/.])\d{1,2}\1\d{1,2}`;
const YEAR_LAST = String.raw`\d{1,2}([-/.])\d{1,2}\2(?:19|20)\d{2}`;
const FULL_DATE = new RegExp(String.raw`(?<!\d|\d[-/.])(?:${YEAR_FIRST}|${YEAR_LAST})(?!\d|[-/.]\d)`, "g");
/** A date at least this old is most likely someone's birth date, whatever stands beside it. */
const OLD_YEARS = 10;

/** The year of a date that exists, or null for 2012-34-56. Day and month may come in either order when the year is last. */
function yearOf(date: string) {
  const [a, b, c] = date.split(/[-/.]/).map(Number) as [number, number, number];
  const exists = (year: number, month: number, day: number) => month >= 1 && month <= 12 && day >= 1 && day <= new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (a > 31) return exists(a, b, c) ? a : null;
  return exists(c, b, a) || exists(c, a, b) ? c : null;
}

/** Recent and coming dates stay: a judge needs them to see that an answer names the wrong one. */
function maskOldDates(value: string) {
  const newest = new Date().getUTCFullYear() - OLD_YEARS;
  return value.replace(FULL_DATE, (match) => { const year = yearOf(match); return year !== null && year <= newest ? "[REDACTED_DATE]" : match; });
}

/** The phone rule takes the hour of a time along: 2026-11-05 08:30. */
function isDate(match: string) {
  const date = match.replace(/ \d{1,2}$/, "");
  return date.replace(FULL_DATE, "") === "" && yearOf(date) !== null;
}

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
  const specific = maskOldDates(maskBirthDates(value)).replace(/(?<![A-Z0-9._%+-])[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[REDACTED_EMAIL]")
    .replace(/\b(?:sk|pk|api|token|secret)[_-][A-Za-z0-9._-]{12,}\b/gi, "[REDACTED_SECRET]");
  return redactNumericParts(specific, (part) => part
    .replace(/\b(?:\+?\d[\d .()-]{7,}\d)\b/g, (match) => isDate(match) ? match : "[REDACTED_PHONE]")
    .replace(/\b\d{3}[- ]?\d{2}[- ]?\d{4}\b/g, "[REDACTED_IDENTIFIER]"));
}
