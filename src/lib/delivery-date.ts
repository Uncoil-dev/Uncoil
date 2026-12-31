/** Checks the delivery date in a run's final answer against the one a tool returned. Text rules only, no model call. */
import { answerAndTools, type GroundingSpan } from "./answer-grounding.ts";

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\b\\.?";
// 2026-12-29, 29 Dec 2026 or Dec 29. Dates such as 04/05 are left out, since they read differently per country.
const DATE = `\\b(?:(\\d{4})-(\\d{2})-(\\d{2})(?!\\d)|(\\d{1,2})(?:[snrt][tdh])?(?: of)? ${MONTH}(?:,? (\\d{4}))?|${MONTH} (\\d{1,2})(?:[snrt][tdh])?\\b(?:,? (\\d{4}))?)`;
const DATES = new RegExp(DATE, "gi");
const DAY_MS = 86_400_000;

type Day = { month: number; day: number; year?: number };

function dayOf(m: (string | undefined)[]): Day | null {
  const month = m[2] ? Number(m[2]) - 1 : MONTHS.indexOf((m[5] ?? m[7])!.toLowerCase().slice(0, 3));
  const day = Number(m[3] ?? m[4] ?? m[8]);
  return month >= 0 && month < 12 && day >= 1 && day <= 31 ? { month, day, year: Number(m[1] ?? m[6] ?? m[9]) || undefined } : null;
}
const daysIn = (text: string) => [...text.matchAll(DATES)].flatMap((m) => dayOf(m) ?? []);

/** Days between two dates, the shorter way round the year when one of them has no year. */
function daysApart(a: Day, b: Day) {
  const years = a.year && b.year;
  const days = Math.abs(Date.UTC(years ? b.year! : 2000, b.month, b.day) - Date.UTC(years ? a.year! : 2000, a.month, a.day)) / DAY_MS;
  return years ? days : Math.min(days, 366 - days);
}

/** "Your order arrives on Friday 20 December": the order itself is what arrives, and the date belongs to that. */
const ORDER = "(?:order|parcel|package|shipment|delivery)";
const PROMISED = new RegExp(`(?:^|[.!?:;\\n"]\\s*|\\b(?:and|so|but) )(?:it|(?:your |the )?${ORDER}(?: #?[a-z]*-?\\d+)?|#?[a-z]+-?\\d+)(?:'s| is| will| should| date)*(?: now| currently| still)? (?:arriv(?:e|es|ing)|be delivered|be with you|is|due|scheduled|expected)(?: (?:to arrive|for|on|the|(?:mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?|sun)(?:day)?,?))* ${DATE}`, "gi");
const HEDGED = /\b(?:if|unless|not|instead|originally|supposed|should have|except|return|refund|replacement|would|could|previous|earlier|last)\b|n't\b/i;
const DATE_FIELD = /^(?:eta|(?:estimated|expected|scheduled)_?(?:delivery|arrival)(?:_?(?:date|at|time))?|(?:delivery|arrival)_?date)$/i;
const NEAR_DATE_FIELD = /eta(?:_|$)|deliver|arriv/i;
const READ_TOOL = /^(?!.*(?:update|set_|change|edit|modify|resched))(?:(?:get|list|look|search|find|check|fetch|read|query|view|track)|.*(?:status|details?)$)/i;

/** Every delivery date in a tool's JSON result, by field name. Another delivery field with a date makes it unclear which one counts. */
function deliveryDates(value: unknown, key = "", found: { days: Day[]; unclear: boolean } = { days: [], unclear: false }) {
  if (Array.isArray(value)) value.forEach((item) => deliveryDates(item, key, found));
  else if (value && typeof value === "object") Object.entries(value).forEach(([name, item]) => deliveryDates(item, name, found));
  else if (typeof value === "string") {
    const days = daysIn(value);
    if (DATE_FIELD.test(key) && days.length < 2) found.days.push(...days);
    else if (days.length && NEAR_DATE_FIELD.test(key.replace(/([a-z])([A-Z])/g, "$1_$2"))) found.unclear = true;
  }
  return found;
}

/**
 * Does the final answer promise a delivery date more than a day away from the only one the tools returned? One day is
 * allowed for time zones. Null unless the answer holds a single date and says plainly that the order arrives then, and
 * when that date comes from anywhere else in the run or a tool that can change the delivery ran: a wrong accusation is
 * worse than a miss.
 */
export function findDeliveryDateMismatch<S extends GroundingSpan>(spans: S[]): { tool: S; answer: S } | null {
  const found = answerAndTools(spans);
  if (!found || found.tools.some((tool) => !READ_TOOL.test(tool.toolName ?? ""))) return null;
  const answer = found.answer.output!.replace(/\\n/g, "\n").replace(/[\u2018\u2019]/g, "'");
  const promise = [...answer.matchAll(PROMISED)][0];
  const said = promise && daysIn(answer).length === 1 ? dayOf(promise) : null;
  if (!said || !new RegExp(`\\b${ORDER}`, "i").test(answer + found.tools.map((tool) => tool.toolName).join(" ").replace(/_/g, " "))) return null;
  // "It's due on 5 January" may be about an invoice, and "order B7" may not be the order the tool was asked about.
  if (/^\W*(?:(?:and|so|but) )?it\b/i.test(promise![0]) && !/arriv|deliver|be with you/i.test(promise![0])) return null;
  const named = new RegExp(`^\\W*(?:(?:and|so|but) )?(?:your |the )?(?:${ORDER} )?#?([a-z]*-?\\d+)\\b`, "i").exec(promise![0])?.[1];
  if (named && !found.tools.some((tool) => new RegExp(`(?<![a-z0-9])${named}(?![a-z0-9])`, "i").test(`${tool.input ?? ""} ${tool.output}`))) return null;
  const after = answer.slice(promise!.index + promise![0].length);
  // A second number makes it a range or a choice: "27 December to 2", "20 December or 3 days later".
  if (/^\s*(?:-|\u2013|\/|to\b|and\b|or\b|until\b)\s*(?:\w+ )?\d/i.test(after) || /^[^.!\n]*\?/.test(after)) return null;
  const start = Math.max(...["\n", ". ", "! ", "? ", ": "].map((end) => answer.lastIndexOf(end, promise!.index)));
  if (HEDGED.test(answer.slice(start + 1).split(/[!?\n]|\.\s+(?=[A-Z])/)[0]! + promise![0])) return null;
  if (spans.some((span) => daysIn(span.input ?? "").some((day) => daysApart(day, said) === 0))) return null;
  const returned: { tool: S; day: Day }[] = [];
  for (const tool of found.tools) {
    if (daysIn(tool.output!).some((day) => daysApart(day, said) === 0)) return null;
    // The date can be in the part that was left out.
    if (tool.output!.includes("… [truncated ")) return null;
    let value: unknown;
    try { value = JSON.parse(tool.output!); } catch { continue; }
    const { days, unclear } = deliveryDates(value);
    if (unclear) return null;
    returned.push(...days.map((day) => ({ tool, day })));
  }
  const first = returned[0];
  if (!first || returned.some(({ day }) => daysApart(first.day, day) !== 0) || daysApart(first.day, said) <= 1) return null;
  return { tool: first.tool, answer: found.answer };
}
