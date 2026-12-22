/**
 * Hides values kept under a secret's name before recorded text goes into a prompt, including values nested in an
 * object or a list, which the plain text rules in redaction.ts can miss. One name list serves parsed JSON and text.
 */
const NAMES = "passwords?|passwd|passphrase|pwd|private[_-]?keys?|credentials?|secrets?|api[_-]?keys?|access[_-]?keys?|authorization|cookies?|signatures?";
const MASK = "[REDACTED_SECRET]";
// A flat value is only hidden when its name ends this way: "authorization_status" and "token_count" are often the clue.
const FLAT_NAME = new RegExp(`(?:${NAMES}|tokens?)(?:[_-]?(?:value|text|string|hash))?$`, "i");
const NESTED_NAME = new RegExp(`(?:${NAMES}|token)`, "i");
const TOKEN_ONLY = new RegExp(`^(?!.*(?:${NAMES})).*token`, "i");
const MAX_DEPTH = 24;

// A mask that replaced one flat value ends the way a value does. A mask that replaced only an opening bracket is
// followed by what was inside it, so it does not count.
const WHOLE_MASK = String.raw`\[redacted\w{0,40}\](?:\\{0,8}["'](?=\s{0,8}(?:[,}\])]|$))|(?=\s{0,8}(?:[}\])]|$|,\s{0,8}\\{0,8}["'][^"'\\]{0,80}\\{0,8}["']\s{0,8}:)|\s(?=[A-Za-z])(?![\w$-]{1,80}\s{0,8}:)(?![^\n[{"]{0,200}[\]}])))`;
// In text that is not whole JSON there is no telling where a secret's object ends, so the rest of the text goes with it.
const OPEN_SECRET = new RegExp(String.raw`((?:${NAMES}|token)[\w-]{0,40}[\\"']{0,8}\s{0,8}[:=]\s{0,8}[\\"']{0,8})(?!${WHOLE_MASK})[[{](?!\s{0,8}[\]}])[\s\S]*`, "i");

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
  return Object.fromEntries(Object.entries(value).map(([name, item]) => [name, hideUnder(name, item) ? MASK : hideIn(item, depth + 1)]));
}

/** Recorded text with secrets hidden. Text that holds none comes back unchanged, spacing included. */
export function hideSecrets(text: string, depth = 0): string {
  if (depth <= MAX_DEPTH && /^\s*[[{"]/.test(text)) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return text.replace(OPEN_SECRET, `$1${MASK} (rest hidden)`);
    }
    const before = depthOver(parsed) ? "" : JSON.stringify(parsed);
    const after = JSON.stringify(hideIn(parsed, depth));
    return before === after ? text : after;
  }
  return text.replace(OPEN_SECRET, `$1${MASK} (rest hidden)`);
}

/** True for nesting too deep to write out safely. */
function depthOver(value: unknown, depth = 0): boolean {
  return isObject(value) && (depth > MAX_DEPTH || Object.values(value).some((item) => depthOver(item, depth + 1)));
}
