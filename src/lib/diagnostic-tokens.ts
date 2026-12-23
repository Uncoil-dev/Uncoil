const TOKEN = /[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}|\d{4}-\d{2}-\d{2}/gi;
const WORD = /[A-Za-z0-9_-]/;
const SECRET_CONTEXT = /(?:[\w-]*(?:password|passwd|secret|token|api[_-]?key|authorization|cookie|credential|signature|sig)["']?\s*[:=]\s*["']?(?:(?:Bearer|Basic)\s+)?|\b(?:Bearer|Basic)\s+|:\/\/[^\s/?#@]*:)$/i;

function validDate(token: string) {
  const [year, month, day] = token.split("-").map(Number);
  if (year < 1 || month < 1 || month > 12 || day < 1) return false;
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  return day <= [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
}

// A short adjacent numeric group can be part of a longer phone or card. Ten digits or more are a number of their own.
function attachedNumbers(value: string, start: number, after: number) {
  const attached = (from: number, step: 1 | -1) => {
    let count = 0;
    let at = from;
    for (; at >= 0 && at < value.length && Math.abs(at - from) < 64; at += step) {
      const code = value.charCodeAt(at);
      if (code >= 48 && code <= 57) {
        if (++count === 10) return false;
      } else if (code !== 32 && code !== 9 && code !== 45) break;
    }
    if (count === 0) return false;
    const token = (step > 0 ? value.slice(from, at) : value.slice(at + 1, from + 1)).replace(step > 0 ? /[ \t-]+$/ : /^[ \t-]+/, "").trim();
    return !(/^\d{4}-\d{2}-\d{2}$/.test(token) && validDate(token));
  };
  return attached(start - 1, -1) || attached(after, 1);
}

// A secret context ends in ":", "=", "Bearer" or "Basic", then spaces or quotes. Looking at that one character first is much faster.
function isSecretContext(value: string, start: number) {
  let at = start - 1;
  while (at >= 0 && at > start - 128 && /[\s"']/.test(value[at])) at--;
  return /[:=rc]/i.test(value[at] ?? "") && SECRET_CONTEXT.test(value.slice(Math.max(0, start - 128), start));
}

// No phone, card or SSN is written with fewer characters.
const SHORTEST_NUMBER = 9;

// Apply numeric rules only outside bounded diagnostic tokens. Secret contexts
// remain subject to the original rules and the caller's secret masking.
export function redactNumericParts(value: string, redact: (part: string) => string): string {
  // Every diagnostic token has a dash.
  if (!value.includes("-")) return redact(value);
  let end = 0;
  let output = "";
  const clean = (part: string) => part.length < SHORTEST_NUMBER ? part : redact(part);
  for (const match of value.matchAll(TOKEN)) {
    const start = match.index!;
    const token = match[0];
    const after = start + token.length;
    if ((start > 0 && WORD.test(value[start - 1])) || isSecretContext(value, start)) continue;
    if (attachedNumbers(value, start, after)) continue;
    const date = token.length === 10;
    if (date && !validDate(token)) continue;
    if (after < value.length && WORD.test(value[after])) {
      if (!date || !/^T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})?(?![A-Za-z0-9_-])/i.test(value.slice(after, after + 40))) continue;
    }
    output += clean(value.slice(end, start)) + token;
    end = after;
  }
  return output + clean(value.slice(end));
}
