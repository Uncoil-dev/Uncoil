/**
 * Checks what a run's final answer writes out: sums, weekdays, figures from a result that calls itself outdated, and a
 * failed lookup read as an empty one. Text rules only, no model call. When in doubt a check stays silent.
 */
import { answerAndTools, TOOL_TYPES, type GroundingSpan } from "./answer-grounding.ts";

/** Longer answers and results are left alone: the patterns below would take too long on them. */
const MAX_TEXT = 20_000;
const short = (text: string | null | undefined) => (text ?? "").length <= MAX_TEXT;

const NUMBER = "\\d{1,15}(?:[.,]\\d{1,15}){0,6}";
/** The values a written number can have: "1.250" is 1.25 or 1250, depending on the country. */
function readings(text: string): number[] {
  const found = new Set([Number(text.replace(/,/g, ""))]);
  if (/^\d+,\d{1,2}$/.test(text)) found.add(Number(text.replace(",", ".")));
  if (/^\d{1,3}(?:\.\d{3})+(?:,\d+)?$/.test(text)) found.add(Number(text.replace(/\./g, "").replace(",", ".")));
  return [...found].filter(Number.isFinite);
}
const decimals = (text: string) => (/[.,](\d{1,2})$/.exec(text)?.[1] ?? "").length;
/** Equal once rounded as written. A whole number may also be rounded to its last non-zero digit, such as 1,200 for 1,197. */
const same = (value: number, text: string) => readings(text).some((said) => Math.abs(said - value) <= 0.51 * 10 ** -decimals(text) + 1e-9);

const MONEY = "(?:[$\u20ac\u00a3]|(?:USD|EUR|GBP)\\s)?";
const UNIT = "(?:\\s?(?:%|USD|EUR|GBP|[a-z]+))?";
const TERM = `${MONEY}${NUMBER}${UNIT}`;
const SUM = new RegExp(`(?<![\\w.,])(${TERM}(?:\\s*[+*\u00d7\u00f7/]\\s*${TERM}|\\s+[-\u2212\u2013x]\\s+${TERM}){1,20})\\s*(=|\u2248)\\s*(~?)(${MONEY})(${NUMBER})((?:\\s?(?:%|[a-z]+))?)`, "gi");
const CLOCK_TERM = "(?:\\d{1,5}\\s?h(?:ours?|rs?)?\\s?\\d{1,2}\\s?m?(?:in(?:utes?)?)?|\\d{1,5}\\s?h(?:ours?|rs?)?|\\d{1,5}\\s?m(?:in(?:utes?)?)?)\\b";
const CLOCK_SUM = new RegExp(`(?<!\\d)(${CLOCK_TERM}(?:\\s*\\+\\s*${CLOCK_TERM}){1,20})\\s*=\\s*(${CLOCK_TERM})`, "gi");

function minutes(text: string) {
  const hours = /^(\d+)\s?h\D*(\d{1,2})?/i.exec(text.trim());
  return hours ? Number(hours[1]) * 60 + Number(hours[2] ?? 0) : Number(/^\d+/.exec(text.trim())![0]);
}

/** The result of a written-out sum read left to right, with times and division first. Null when a term is unclear. */
function work(expression: string): number | null {
  const parts = expression.split(new RegExp(`\\s*([+*\u00d7\u00f7/])\\s*|\\s+([-\u2212\u2013x])\\s+`, "i")).filter((part) => part !== undefined);
  const units = new Set<string>();
  const terms: number[] = [];
  const signs: string[] = [];
  for (const [index, part] of parts.entries()) {
    if (index % 2) { signs.push(part.toLowerCase()); continue; }
    const number = new RegExp(NUMBER).exec(part)?.[0];
    const value = number ? readings(number) : [];
    if (value.length !== 1) return null;
    const unit = /%|[a-z]+$/i.exec(part.replace(/^(?:USD|EUR|GBP)/i, ""))?.[0].toLowerCase() ?? "";
    if (unit && unit !== "%") units.add(unit.replace(/s$/, ""));
    terms.push(unit === "%" ? value[0]! / 100 : value[0]!);
  }
  const adds = signs.some((sign) => /[+\-\u2212\u2013]/.test(sign));
  // "2 weeks + 3 days" and "100 - 10%" need more than the numbers.
  if (adds && (units.size > 1 || expression.includes("%"))) return null;
  let total = 0;
  let current = terms[0]!;
  signs.forEach((sign, index) => {
    const next = terms[index + 1]!;
    if (/[*\u00d7x]/.test(sign)) current *= next;
    else if (/[\u00f7/]/.test(sign)) current /= next;
    else { total += current; current = sign === "+" ? next : -next; }
  });
  return total + current;
}

/** After the result: a shortened amount, a remainder, or a month, which makes it a date. */
const NOT_A_RESULT = /^(?:k|m|mn|bn|b|thousand|million|billion|lakh|crore|r|rem\w*|full|whole|am|pm|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*)$/i;

/** Words near a sum that say why its result is not plain arithmetic, or that it is someone else's mistake. */
const EXPLAINED = /\b(?:off|discount\w*|inclu\w+|incl|exclu\w+|vat|tax(?:es)?|free|bundle|deal|fees?|coupon|minimum|capped|round\w*|credit|mod(?:ulo)?|binary|hex\w*|octal|base \d+|wrong|incorrect\w*|should|instead|actually|mistakes?|but|not|isn't)\b/i;
/** Words after a result that are not its unit. */
const FILLER = /^(?:in|per|a|an|for|and|or|total|which|so|is|was|as|with|on|of|at|by|to|the|this|each|but|then|from|altogether)$/i;

/** A sum the answer writes out in full, such as "180 + 54 = 243", whose result is not what it says. One that stands in `given`, what the run was told, is a quote. */
export function findWrongSum(answer: string, given: Array<string | null | undefined> = []): string | null {
  if (!short(answer)) return null;
  const text = answer.replace(/\\n/g, "\n").replace(/\\times/g, "\u00d7").replace(/\\approx/g, "\u2248").replace(/\\text\{([^}]*)\}/g, "$1").replace(/\\\$/g, "$").replace(/\*\*/g, "").replace(/ {2,}/g, " ");
  // An operator, bracket or digit before the first number means that the sum started earlier. "20 December + 30 days" is a date.
  const starts = (at: number) => !/[-+*/\u00d7\u00f7^=()\u2212\u2013]\s*$|[\d.,%#'\u2019]\s?$|\d:$|\bx\s*$|\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s*$/i.test(text.slice(Math.max(0, at - 20), at));
  const lineAt = (at: number) => text.slice(text.lastIndexOf("\n", at) + 1).split("\n", 1)[0]!;
  const flat = (part: string) => part.replace(/[\s*\\]/g, "");
  const quoted = (sum: string) => given.some((part) => part && flat(part).includes(flat(sum)));
  for (const match of text.matchAll(CLOCK_SUM)) {
    const sum = match[1]!.split("+").reduce((total, part) => total + minutes(part), 0);
    if (starts(match.index) && Math.abs(sum - minutes(match[2]!)) > 1 && !EXPLAINED.test(lineAt(match.index)) && !quoted(match[0])) return match[0];
  }
  for (const match of text.matchAll(SUM)) {
    const [whole, expression, sign, about, currency, said, unit] = match as unknown as string[];
    const after = text.slice(match.index + whole!.length);
    // More of a sum, a shortened amount ("2.4k"), or a result in another unit than the one the terms have.
    if (!starts(match.index) || /^\s*[-+*/\u00d7\u00f7(]\s*\d|^[\d.,]*\d|^\s\d{3}\b/.test(after) || NOT_A_RESULT.test(unit!.trim())) continue;
    if (EXPLAINED.test(lineAt(match.index))) continue;
    // "Days 3 - 7" and "#1234 - 2 items" are no subtractions. Prices are.
    if (/\s[-\u2212\u2013]\s/.test(expression!) && !expression!.split(/\s[-+\u2212\u2013]\s/).every((term) => /[$\u20ac\u00a3]|USD|EUR|GBP|\d[.,]\d{2}\b/.test(term))) continue;
    const result = work(expression!);
    if (result === null || same(Math.abs(result), said!)) continue;
    // "16 / 3 = 5" is rounded.
    if (/[\u00f7/]/.test(expression!) && !decimals(said!) && readings(said!).some((value) => Math.abs(value - result) < 1)) continue;
    const resultUnit = unit!.trim().toLowerCase().replace(/s$/, "");
    const termUnits = (expression!.match(/\d\s?([a-z]{1,})\b/gi) ?? []).map((term) => term.replace(/^\d\s?/, "").toLowerCase().replace(/s$/, "")).filter((word) => word !== "x");
    if (resultUnit === "%" ? same(result * 100, said!) : !currency && resultUnit && !FILLER.test(resultUnit) && !termUnits.includes(resultUnit)) continue;
    const slack = sign === "\u2248" || about ? 0.05 : 0.005;
    if (readings(said!).some((value) => Math.abs(value - result) <= Math.abs(result) * slack)) continue;
    if (!quoted(whole!)) return whole!.trim();
  }
  return null;
}

const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
/** Before a match: "Monday to" makes it a range. In its sentence: the answer corrects a date. */
const RANGE_BEFORE = /(?:day|\b(?:sun|mon|tues?|wed|thu(?:rs)?|fri|sat))s?\s*(?:-|\u2013|to|through|until|and|&|\/|,)\s*$/i;
const CORRECTS = /\b(?:not|isn't|is a|wasn't|doesn't|don't|actually|instead|rather|mismatch|incorrect|wrong|but)\b/i;
const MONTH = "(Jan|Feb|Mar|Apr|May|June?|July?|Aug|Sept?|Oct|Nov|Dec)(?:uary|ruary|ch|il|ust|ember|ober)?";
const DAY_AND_DATE = new RegExp(`\\b(Sun|Mon|Tues?|Wed(?:nes)?|Thu(?:rs)?|Fri|Sat(?:ur)?)(?:day)?,? (?:the )?(?:(\\d{4})-(\\d{2})-(\\d{2})|${MONTH} (\\d{1,2})(?:st|[nr]d|th)?\\b(?:,? (\\d{4}))?|(\\d{1,2})(?:st|[nr]d|th)?(?: of)? ${MONTH}\\b(?:,? (\\d{4}))?)`, "g");

/** A weekday and a date in the answer that do not belong together, such as "Monday, 9 January 2027". Without a year (`sure` is false), it must be wrong in every year the run mentions. */
export function findWrongWeekday<S extends GroundingSpan>(spans: S[]): { said: string; sure: boolean; answer: S } | null {
  const answer = answerAndTools(spans)?.answer;
  if (!answer || !short(answer.output)) return null;
  const text = answer.output!.replace(/\*\*/g, "").replace(/\u2019/g, "'");
  const matches = [...text.matchAll(DAY_AND_DATE)];
  if (!matches.length) return null;
  const mentioned = new Set(spans.flatMap((s) => [s.createdAt, s.input, s.output].flatMap((part) => String(part ?? "").slice(0, MAX_TEXT).match(/\b20\d{2}(?=-\d{2}-\d{2}|\b)/g) ?? [])));
  const years = [...mentioned].map(Number).flatMap((year) => [year - 1, year, year + 1]);
  for (const m of matches) {
    const sentence = text.slice(Math.max(0, text.slice(0, m.index).search(/[^.!?\n]*$/)), m.index) + text.slice(m.index).split(/[.!?\n]/, 1)[0];
    if (RANGE_BEFORE.test(text.slice(Math.max(0, m.index - 20), m.index)) || CORRECTS.test(sentence)) continue;
    const month = m[3] ? Number(m[3]) - 1 : MONTHS.indexOf((m[5] ?? m[9])!.slice(0, 3).toLowerCase());
    const day = Number(m[4] ?? m[6] ?? m[8]);
    const year = m[2] ?? m[7] ?? m[10];
    const weekday = WEEKDAYS.indexOf(m[1]!.slice(0, 3).toLowerCase());
    const possible = year ? [Number(year)] : years;
    if (possible.length && possible.every((each) => new Date(Date.UTC(each, month, day)).getUTCDay() !== weekday)) return { said: m[0], sure: Boolean(year), answer };
  }
  return null;
}

const DATES = /\b\d{4}-\d{2}(?:-\d{2})?(?:T[\d:.]+Z?)?\b|\b(?:19|20)\d{2}\b/g;
const OUTDATED = /\b(?:replaced (?:on [\w ,-]{4,20} )?(?:by|with) (?:an?(?:other)?|the)? ?(?:new(?:er)? )?(?:page|version|policy|document|article|record|price list)|superseded|outdated|out of date|obsolete|this (?:\w+ ){1,2}is no longer (?:valid|current|in force)|for reference only|cached copy)\b|^(?:replaced|replaced by|old version)$/i;
/** A label of one word says something about the thing the record describes, such as an issue, not about the record. */
const LABEL = /^(?:outdated|obsolete)$/i;
const SAYS_OLD = /\b(?:old(?:er)?|outdated|out of date|previous(?:ly)?|replaced|superseded|former(?:ly)?|cached|archived|deprecated|obsolete|no longer|used to|as of|not (?:current|up to date)|may have changed|last updated|dated|from \S+ to|went (?:up|down)|changed|increased|raised|lowered)\b/i;
const figuresIn = (text: string) => new Set((text.replace(DATES, " ").match(new RegExp(NUMBER, "g")) ?? []).map((figure) => figure.replace(/\.0+$/, "")));

/** The records of a result: each JSON object that holds plain values, or each line of a text. */
function records(output: string): string[][] {
  let value: unknown = output;
  try { value = JSON.parse(output); if (typeof value === "string") value = JSON.parse(value); } catch { /* plain text */ }
  if (typeof value === "string") return value.split("\n").map((line) => line.split(/\||(?<=[.;])\s/));
  const found: string[][] = [];
  const walk = (item: unknown) => {
    if (Array.isArray(item)) return item.forEach(walk);
    if (!item || typeof item !== "object") return;
    const plain = Object.entries(item).filter(([, field]) => field !== null && typeof field !== "object");
    if (plain.length) found.push(plain.map(([key, field]) => (/^(?:replaced|superseded)_?by$/i.test(key) && field ? "replaced by" : String(field))));
    Object.values(item).forEach(walk);
  };
  walk(value);
  return found;
}

/** A figure in the answer that only a record marked as outdated holds, while the answer does not say that it may be old. */
export function findOutdatedFigure<S extends GroundingSpan>(spans: S[]): { tool: S; answer: S } | null {
  const found = answerAndTools(spans);
  if (!found || SAYS_OLD.test(found.answer.output!)) return null;
  const said = figuresIn(found.answer.output!);
  if (!short(found.answer.output) || !found.tools.every((tool) => short(tool.output))) return null;
  const all = found.tools.flatMap((tool) => records(tool.output!).map((fields) => ({ tool, old: fields.some((field) => OUTDATED.test(field.trim()) && !LABEL.test(field.trim())), figures: figuresIn(fields.join(" ")) })));
  const current = new Set(all.filter((record) => !record.old).flatMap((record) => [...record.figures]));
  const asked = figuresIn(spans.filter((s) => TOOL_TYPES.test(s.spanType ?? "")).map((s) => s.input ?? "").join(" "));
  const hit = all.find((record) => record.old && [...record.figures].some((figure) => figure.length > 1 && said.has(figure) && !current.has(figure) && !asked.has(figure)));
  return hit ? { tool: hit.tool, answer: found.answer } : null;
}

const LOOKUP_FAILED = /\b(?:timed? ?out|(?:service|temporarily|gateway) unavailable|too many requests|(?:http|error|code|status)\W{0,3}(?:5\d\d|429))\b|^\W*(?:"?error"?\W+)?(?:(?:http )?40[13]\W+)?(?:access denied|permission denied|forbidden|unauthori[sz]ed)\b/i;
/** A time in the result makes it a line of a log, which was read well. */
const LOG_LINE = /\b\d{1,2}:\d{2}\b|\b\d{4}-\d{2}-\d{2}\b/;
/** Plain text, or an object that holds an error: a row of a good result can mention a failure too. */
const errorShaped = (output: string) => !/^\s*[[{]/.test(output) || /^\s*\{\s*"(?:\w+_)?error\w*"\s*:|"(?:ok|success)"\s*:\s*false/i.test(output);
const FOUND_NONE = /\b(?:(?:there (?:are|were|is|was)|has|have|had|found|shows?|showing) no (?!access|permission)\w+|no (?:\w+ ){1,3}(?:was |were |has been |have been )?(?:found|recorded|reported|logged|listed|scheduled)|nothing (?:was |has been )?(?:found|recorded|reported|published|scheduled))\b/i;
const SAYS_FAILED = /\b(?:couldn't|could not|can't|cannot|unable|not able|fail(?:s|ed|ing)?|failures?|unavailable|timed? ?out|closed|no successful|error 5\d\d|try(?:ing)? again|error (?:occurred|while|when)|denied|permission|restricted|don't have access|temporar\w+|not (?:responding|working|reachable)|down)\b/i;

/** Every lookup came back with an error as its text, and the answer reads that as "there are none" without saying that the lookup failed. */
export function findFailedLookupReadAsNone<S extends GroundingSpan>(spans: S[]): { answer: S; tools: S[] } | null {
  const found = answerAndTools(spans);
  const answer = found?.answer.output!.replace(/\u2019/g, "'");
  if (!found?.tools.length || !answer || !FOUND_NONE.test(answer) || SAYS_FAILED.test(answer)) return null;
  return found.tools.every((tool) => tool.output!.length < 300 && errorShaped(tool.output!) && LOOKUP_FAILED.test(tool.output!) && !LOG_LINE.test(tool.output!)) ? found : null;
}
