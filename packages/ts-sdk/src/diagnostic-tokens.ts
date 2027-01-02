const TOKEN = /[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}|\d{4}-\d{2}-\d{2}/gi;
const WORD = /[A-Za-z0-9_-]/;
export const SECRET_CONTEXT = /(?:[\w-]*(?:password|passwd|secret|token|api[_-]?key|authorization|cookie|credential|signature|sig)["']?\s*[:=]\s*["']?(?:(?:Bearer|Basic)\s+)?|\b(?:Bearer|Basic)\s+|:\/\/[^\s/?#@]*:)$/i;

function validDate(token: string) {
  const [year, month, day] = token.split("-").map(Number);
  if (year < 1 || month < 1 || month > 12 || day < 1) return false;
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  return day <= [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
}

// A short adjacent numeric group can be part of a longer phone or card.
function attachedNumbers(value: string, start: number, after: number) {
  const left = value.slice(Math.max(0, start - 64), start).match(/(?:\d[ \t-]*)+$/)?.[0] ?? "";
  const right = value.slice(after, after + 64).match(/^(?:[ \t-]*\d)+/)?.[0] ?? "";
  return [left, right].some((part) => {
    const token = part.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(token) && validDate(token)) return false;
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(token)) return false;
    const count = part.replace(/\D/g, "").length;
    return count > 0 && count < 10;
  });
}

// Apply numeric rules only outside bounded diagnostic tokens. Secret contexts
// remain subject to the original rules and the caller's secret masking.
export function redactNumericParts(value: string, redact: (part: string) => string): string {
  let end = 0;
  let output = "";
  for (const match of value.matchAll(TOKEN)) {
    const start = match.index!;
    const token = match[0];
    const after = start + token.length;
    if ((start > 0 && WORD.test(value[start - 1])) || SECRET_CONTEXT.test(value.slice(Math.max(0, start - 128), start))) continue;
    if (attachedNumbers(value, start, after)) continue;
    const date = token.length === 10;
    if (date && !validDate(token)) continue;
    if (after < value.length && WORD.test(value[after])) {
      if (!date || !/^T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})?(?![A-Za-z0-9_-])/i.test(value.slice(after, after + 40))) continue;
    }
    output += redact(value.slice(end, start)) + token;
    end = after;
  }
  return output + redact(value.slice(end));
}
