import { sanitizePromptLabel, sanitizePromptText } from "./prompt-sanitize.ts";
import { TOLD_IT_WORKED } from "./voice-calls/call-ending.ts";

const MAX = 200;
const MESSAGE_KEYS = ["errors", "message", "error_description", "detail", "msg", "error", "title", "reason"];
// For bodies that are not valid JSON: Python's dict repr, or JSON cut off by a length limit.
const LOOSE = /(["'])(?:message|msg|detail|error_description)\1\s*:\s*(["'])((?:\\.|(?!\2)[^\\])+)/;

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

// The field goes after the reason: "password: ..." would read as a secret and be masked.
const fieldError = (field: string, reason: string) => (/^field required$/i.test(reason) ? `${field} is required` : `${reason} (${field})`);

/** The sentence a person would read in a parsed error body, or "" when there is none. */
function dig(value: unknown, depth = 0): string {
  if (depth > 5) return "";
  if (typeof value === "string") return fromBody(value, depth + 1) || value.trim();
  if (Array.isArray(value)) {
    const first = dig(value[0], depth + 1);
    return first && value.length > 1 ? `${first} (and ${value.length - 1} more)` : first;
  }
  if (!isObject(value)) return "";
  // Validation errors name the field apart from the message (FastAPI "loc", Zod "path").
  const at = value.loc ?? value.path;
  const text = value.msg ?? value.message;
  if (Array.isArray(at) && typeof text === "string") {
    const field = at.filter((part) => part !== "body" && part !== "query" && part !== "path").join(".");
    if (!field) return text;
    return fieldError(field, text);
  }
  if (isObject(value.error)) {
    const inner = dig(value.error, depth + 1);
    if (inner) return inner;
  }
  for (const key of MESSAGE_KEYS) {
    const found = dig(value[key], depth + 1);
    if (found) return found;
  }
  return "";
}

/** The message inside a JSON error body that ends the text, such as `422 Unprocessable Entity: {...}`. */
function fromBody(text: string, depth = 0): string {
  const starts = [...text.matchAll(/[{[]/g)].slice(0, 5).map((match) => match.index);
  for (const start of starts) {
    let body: unknown;
    try { body = JSON.parse(text.slice(start)); } catch { continue; }
    // A bare list of words inside a sentence ('Missing keys ["a"]') is part of the sentence, not a body.
    if (Array.isArray(body) && !isObject(body[0])) return "";
    return dig(body, depth);
  }
  if (!/[{[]\s*["']/.test(text)) return "";
  return LOOSE.exec(text)?.[3]
    .replace(/\\u([0-9a-f]{4})/gi, (_, code) => String.fromCharCode(parseInt(code, 16)))
    .replace(/\\(["'\\/])/g, "$1").replace(/\\[nrt]/g, " ") ?? "";
}

// Pydantic: a heading, the field (absent for a check on the whole model), then the indented reason.
const PYDANTIC = /(\d+) validation errors? for [^\n]+\n(?:([^ \t\n][^\n]*)\n)?[ \t]+([^\n]+?)(?: \[type=[^\n]*)?(?:\n|$)/;
const PYTHON_ERROR = /^[A-Za-z_][\w.]*(?:Error|Exception|Warning|Exit|Interrupt|Iteration)\b/;

/** The part of a multi-line error that names what went wrong. */
function telling(text: string): string {
  const pydantic = PYDANTIC.exec(text.replace(/\r/g, ""));
  if (pydantic) {
    const more = Number(pydantic[1]) - 1;
    const reason = pydantic[3].trim();
    return `${pydantic[2] ? fieldError(pydantic[2].trim(), reason) : reason}${more > 0 ? ` (and ${more} more)` : ""}`;
  }
  const lines = text.split(/\r?\n/).filter((line) => line.trim());
  const traceback = text.lastIndexOf("Traceback (most recent call last)");
  if (traceback !== -1) {
    const after = text.slice(traceback).split(/\r?\n/).slice(1).filter((line) => /^\S/.test(line));
    const named = after.findLastIndex((line) => PYTHON_ERROR.test(line));
    const found = after.slice(named === -1 ? -1 : named).join(" ");
    if (found) return found;
  }
  // A first line that is only a heading ("Error:") says nothing without the next one.
  return lines[0].endsWith(":") && lines[1] ? `${lines[0]} ${lines[1].trim()}` : lines[0];
}

// "max_tokens: Input should be ..." is about a setting, and would otherwise be masked as `token: value`.
const TOKEN_COUNT_FIELD = /\b((?:max|min|input|output|prompt|completion|total)\w*tokens): (?=[A-Za-z]+ )/gi;
// Words that introduce a secret, then a value with both a digit and another character ("password hunter2").
const NAMED_SECRET = /\b((?:api[ _-]?key|key|token|secret|password|passwd|passphrase|pwd|credential)(?: (?:provided|is|was|given|supplied|used))*[ \t]*[:=]?[ \t]*["'`]?)(?=[^\s"'`,;()[\]]*\d)(?=[^\s"'`,;()[\]]*[^\d\s.])[^\s"'`,;()[\]]{3,}[^\s"'`,;()[\].]/gi;

/**
 * Stricter than the shared redaction, for one line shown on an overview page: secrets with no known shape, and the
 * part of a link after its host (a webhook link is itself the secret).
 */
function hideUnknownSecrets(line: string): string {
  return line
    .replace(/\b([a-z][a-z0-9+.-]*:\/\/[^\s/?#"'<>]+)[/?#][^\s"'<>]*[^\s"'<>.,;:)]/gi, "$1/…")
    .replace(NAMED_SECRET, "$1[REDACTED_SECRET]")
    // Long runs of letters and digits. Model names are lowercase with hyphens, so they stay.
    .replace(/(?<![A-Za-z0-9])(?=[A-Za-z0-9]*\d)(?=[A-Za-z0-9]*[A-Za-z])[A-Za-z0-9]{16,}/g, "[REDACTED_SECRET]")
    .replace(/(?<![\w-])(?=[\w-]*\d)(?=[\w-]*[a-z])(?=[\w-]*[A-Z])[\w-]{20,}/g, "[REDACTED_SECRET]");
}

/** The part of a raw error that says what went wrong, not yet masked: never show it, use `readableError`. */
export function errorLine(raw: string | null | undefined): string {
  const text = String(raw ?? "").trim();
  if (!text) return "";
  const multiline = PYDANTIC.test(text.replace(/\r/g, "")) || text.includes("Traceback (most recent call last)");
  const found = multiline ? telling(text) : "";
  return multiline ? fromBody(found) || found : fromBody(text) || telling(text);
}

/**
 * Cleans the two cuts in a long error read from both ends (`errorEnds`: 4,000 characters, a newline, 4,000 more),
 * before anything is masked: half a key or address is too short to be recognised. The first part loses its cut word
 * and any digit groups before it (a card number with spaces). The second keeps whole lines only, so a value never
 * loses the words that mark it as a secret.
 */
export function dropCutWords(text: string): string {
  const chars = text.length > 8000 ? Array.from(text) : [];
  if (chars.length <= 8000) return text;
  const head = chars.slice(0, 4000).join("").replace(/\S*$/, "").replace(/[\d -]+$/, "");
  const tail = chars.slice(4001).join("");
  const line = tail.indexOf("\n");
  return `${head}\n${line === -1 ? "" : tail.slice(line + 1)}`;
}

/**
 * One line a person can read from a raw error message: the message inside a JSON error body, otherwise the line that
 * names the error. Secrets and personal data are masked. Used for display only; grouping keeps its own key.
 */
export function readableError(raw: string | null | undefined): string {
  const message = errorLine(raw);
  if (!message) return "";
  const shown = hideUnknownSecrets(sanitizePromptLabel(message.replace(TOKEN_COUNT_FIELD, "$1 - "), 2000)).replace(/\s+/g, " ").trim();
  return shown.length > MAX ? `${shown.slice(0, MAX - 1).replace(/[\uD800-\uDBFF]$/, "")}…` : shown;
}

const SHORT_MAX = 300;

/**
 * The start of an error. A claim made to a phone caller comes last and decides the advice, so it is kept.
 * That moves the cut, so secrets are masked first: half an address would no longer be recognised.
 */
export function shortError(text: string): string {
  if (text.length <= SHORT_MAX || !text.endsWith(TOLD_IT_WORKED)) return text.slice(0, SHORT_MAX);
  const ending = `… ${TOLD_IT_WORKED}`;
  return sanitizePromptText(text.slice(0, -TOLD_IT_WORKED.length), text.length).slice(0, SHORT_MAX - ending.length) + ending;
}
