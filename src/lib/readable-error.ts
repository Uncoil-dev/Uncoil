import { sanitizePromptLabel } from "./prompt-sanitize.ts";

const MAX = 200;
const MESSAGE_KEYS = ["errors", "message", "error_description", "detail", "msg", "error", "title", "reason"];
// For bodies that are not valid JSON: Python's dict repr, or JSON cut off by a length limit.
const LOOSE = /(["'])(?:message|msg|detail|error_description)\1\s*:\s*(["'])((?:\\.|(?!\2)[^\\])+)/;

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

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
    return /^field required$/i.test(text) ? `${field} is required` : `${field}: ${text}`;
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
  return LOOSE.exec(text)?.[3].replace(/\\(["'\\/])/g, "$1").replace(/\\[nrt]/g, " ") ?? "";
}

/**
 * One line a person can read from a raw error message: the message inside a JSON error body, otherwise the line that
 * names the error. Secrets and personal data are masked. Used for display only; grouping keeps its own key.
 */
export function readableError(raw: string | null | undefined): string {
  const text = String(raw ?? "").trim();
  if (!text) return "";
  const lines = text.split(/\r?\n/).filter((line) => line.trim());
  // A Python traceback names the error on its last line; other stack traces on the first.
  const line = text.startsWith("Traceback (") ? lines[lines.length - 1] : lines[0];
  const shown = sanitizePromptLabel(fromBody(text) || line, 2000).replace(/\s+/g, " ").trim();
  return shown.length > MAX ? `${shown.slice(0, MAX - 1).replace(/[\uD800-\uDBFF]$/, "")}…` : shown;
}
