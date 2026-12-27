/**
 * Hides values kept under a secret's name before recorded text goes into a prompt, including values nested in an
 * object or a list, which the plain text rules in redaction.ts can miss. One name list serves parsed JSON and text.
 */
const NAMES = "passwords?|passwd|passphrase|pwd|private[_-]?keys?|credentials?|secret[_-]?keys?(?:[_-]?base)?|secrets?|api[_-]?keys?|access[_-]?keys?|authorization|cookies?|signatures?";
const MASK = "[REDACTED_SECRET]";
// A flat value is only hidden when its name ends this way: "authorization_status" and "token_count" are often the clue.
// Names such as DB_PASSWORD_PROD and token_secret_2 say which one it is at the end.
const WHICH = "(?:[_-](?:prod|production|live|staging|stage|test|dev|development|local|old|new|primary|secondary|v?\\d{1,3}))";
const FLAT = `(?:${NAMES}|tokens?)(?:[_-]?(?:value|text|string|hash))?${WHICH}?`;
const FLAT_NAME = new RegExp(`${FLAT}$`, "i");
const NESTED_NAME = new RegExp(`(?:${NAMES}|token)`, "i");
const TOKEN_ONLY = new RegExp(`^(?!.*(?:${NAMES})).*token`, "i");
const MAX_DEPTH = 24;

// A mask that replaced one flat value ends the way a value does. A mask that replaced only an opening bracket is
// followed by what was inside it, so it does not count.
const WHOLE_MASK = String.raw`\[redacted\w{0,40}\](?:\\{0,8}["'](?=\s{0,8}(?:[,}\])]|$))|(?=\s{0,8}(?:[}\])]|$|,\s{0,8}\\{0,8}["'][^"'\\]{0,80}\\{0,8}["']\s{0,8}:)|\s(?=[A-Za-z])(?![\w$-]{1,80}\s{0,8}:)(?![^\n[{"]{0,200}[\]}])))`;
// Python prints usage as "input_token_details={'cache_read': 0}". Such a field passes when its own name and every name
// inside it are known usage names holding plain counts. One other name or value inside it and the whole object is hidden.
const TOKEN_KIND = "(?:input|output|prompt|completion|total|cached|reasoning|audio|text|image|accepted_prediction|rejected_prediction)";
const COUNT_NAME = String.raw`(?:${TOKEN_KIND}(?:_tokens)?|cache_(?:read|creation|write)(?:_input_tokens)?|ephemeral_(?:5m|1h)_input_tokens)`;
const DETAILS_NAME = String.raw`(?:(?:input|output|prompt|completion)_)?tokens?_details`;
const quoted = (name: string) => String.raw`\\{0,8}["']${name}\\{0,8}["']\s{0,4}:\s{0,4}`;
const listOf = (pair: string) => String.raw`\{\s{0,4}(?:${pair}\s{0,4}(?:,\s{0,4}${pair}\s{0,4}){0,20})?\}`;
const COUNT = String.raw`${quoted(COUNT_NAME)}(?:\d{1,9}|None|null)(?![\w.])`;
const USAGE_COUNTS = String.raw`(?<=(?:^|[^\w-])(?:(?:input|output|prompt|completion)_)?)(?:tokens?_details|token_usage)[\\"']{0,8}\s{0,8}[:=]\s{0,8}${listOf(`(?:${COUNT}|${quoted(DETAILS_NAME)}(?:None|null|${listOf(COUNT)}))`)}`;
// In text that is not whole JSON there is no telling where a secret's object ends, so the rest of the text goes with it.
const OPEN_SECRET = new RegExp(String.raw`((?!${USAGE_COUNTS})(?:${NAMES}|token)[\w-]{0,40}[\\"']{0,8}\s{0,8}[:=]\s{0,8}[\\"']{0,8})(?!${WHOLE_MASK})[[{](?!\s{0,8}[\]}])[\s\S]*`, "i");
// The same names in plain text: name=value, name: 'value' and "name":"value", with any quoting.
const FLAT_TEXT = new RegExp(String.raw`(${FLAT})(\\{0,8}["'\`]?\s{0,8}[:=]\s{0,8})(\\{0,8}["'\`])?`, "gi");
// Left for others: masks, brackets (handled above), empty values and bearer headers, which redaction.ts hides with their own label.
const NOT_A_VALUE = /\s*(?:[[{&}\])"'`]|\\|$|Bearer\s|(?:null|none|undefined|true|false)\b)/iy;
const LINE_REST = /[^\r\n&}\])"'`]*/y;
const FIRST_WORD = /\S{0,40}/y;

const readAt = (pattern: RegExp, text: string, at: number) => {
  pattern.lastIndex = at;
  return pattern.exec(text)?.[0];
};

/** Hides name and value pairs. A quoted value ends at its own quote; an unquoted one runs to the end of the line, a quote or a closing bracket, like the credential rules in redaction.ts. */
function hideFlat(text: string): string {
  let out = "";
  let done = 0;
  FLAT_TEXT.lastIndex = 0;
  for (let match = FLAT_TEXT.exec(text); match; match = FLAT_TEXT.exec(text)) {
    const [, name, between, quote] = match;
    const start = FLAT_TEXT.lastIndex;
    let end = start;
    if (quote) {
      end = text.indexOf(quote, start);
      // An escaped quote inside the value does not end it.
      while (end > 0 && text[end - 1] === "\\") end = text.indexOf(quote, end + 1);
      if (end < 0) end = text.length;
      if (end === start || /^\s*\[redacted\w{0,40}\]$/i.test(text.slice(start, Math.min(end, start + 80)))) continue;
    } else {
      if (readAt(NOT_A_VALUE, text, start) !== undefined) continue;
      const word = readAt(FIRST_WORD, text, start) ?? "";
      // Counters, and sentences such as "invalid signature: timestamp too old", are not secrets.
      if (/^tokens?$/i.test(name) && /^\d+(?!\w)/.test(word)) continue;
      if (/^(?:signature|cookie)s?$/i.test(name) && between.includes(":") && /^[A-Za-z]+$/.test(word)) continue;
      end = start + (readAt(LINE_REST, text, start) ?? "").length;
    }
    out += text.slice(done, start) + MASK;
    done = end;
    FLAT_TEXT.lastIndex = end;
  }
  return out + text.slice(done);
}

const hideInText = (text: string) => hideFlat(text.replace(OPEN_SECRET, `$1${MASK} (rest hidden)`));

const isObject = (value: unknown): value is object => !!value && typeof value === "object";
const hasText = (value: unknown, depth = 0): boolean => (isObject(value) ? depth > MAX_DEPTH || Object.values(value).some((item) => hasText(item, depth + 1)) : typeof value === "string" && value !== "");

function hideUnder(name: string, value: unknown): boolean {
  if (value === null || value === "" || typeof value === "boolean") return false;
  if (isObject(value)) return NESTED_NAME.test(name) && Object.keys(value).length > 0 && (!TOKEN_ONLY.test(name) || hasText(value));
  return FLAT_NAME.test(name) && (typeof value === "string" || !TOKEN_ONLY.test(name));
}

/** The value with secrets hidden, at any depth and inside JSON kept as text. Empty values stay, because an empty result is often the clue. */
function hideIn(value: unknown, depth: number): unknown {
  if (typeof value === "string") return hideSecrets(value, depth + 1);
  if (!isObject(value)) return value;
  if (depth > MAX_DEPTH) return "[REDACTED_DEEP]";
  if (Array.isArray(value)) return value.map((item) => hideIn(item, depth + 1));
  // A header or setting is often listed as { name: "password", value: "..." }.
  const { name: listed = (value as { key?: unknown }).key } = value as { name?: unknown };
  const label = typeof listed === "string" ? listed : "";
  return Object.fromEntries(Object.entries(value).map(([name, item]) => [name, hideUnder(name, item) || (name === "value" && label && hideUnder(label, item)) ? MASK : hideIn(item, depth + 1)]));
}

/** Recorded text with secrets hidden. Text that holds none comes back unchanged, spacing included. */
export function hideSecrets(text: string, depth = 0): string {
  if (depth <= MAX_DEPTH && /^\s*[[{"]/.test(text)) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return hideInText(text);
    }
    const before = depthOver(parsed) ? "" : JSON.stringify(parsed);
    const after = JSON.stringify(hideIn(parsed, depth));
    return before === after ? text : after;
  }
  return hideInText(text);
}

/** True for nesting too deep to write out safely. */
function depthOver(value: unknown, depth = 0): boolean {
  return isObject(value) && (depth > MAX_DEPTH || Object.values(value).some((item) => depthOver(item, depth + 1)));
}
