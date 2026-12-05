/** Payloads longer than this many characters render collapsed. */
export const PAYLOAD_COLLAPSE_THRESHOLD = 20_000;
/** Characters shown while a payload is collapsed. */
export const PAYLOAD_PREVIEW_CHARS = 1_000;

export function isLargePayload(text: string): boolean {
  return text.length > PAYLOAD_COLLAPSE_THRESHOLD;
}

/** First `limit` characters of the text, never ending on half of a surrogate pair. */
export function payloadPreview(text: string, limit: number = PAYLOAD_PREVIEW_CHARS): string {
  if (text.length <= limit) return text;
  const lastUnit = text.charCodeAt(limit - 1);
  const cut = lastUnit >= 0xd800 && lastUnit <= 0xdbff ? limit - 1 : limit;
  return text.slice(0, cut);
}

/** Human-readable UTF-8 size of the text, e.g. "812 B", "48.8 KB", "1.2 MB". */
export function payloadSizeLabel(text: string): string {
  const bytes = new TextEncoder().encode(text).length;
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const TRUNCATION_SUFFIX = /… \[truncated (\d+) chars\]$/;

/** Number of characters the SDK cut from a payload, read from its trailing "… [truncated N chars]" marker; null when the text was not cut. */
export function truncatedChars(text: string): number | null {
  const match = TRUNCATION_SUFFIX.exec(text);
  return match ? Number(match[1]) : null;
}

/**
 * Copy of a parsed payload without null, empty-string, empty-array and empty-object values,
 * removed recursively. 0 and false are kept. Returns undefined when nothing is left.
 */
export function pruneEmpty(value: unknown): unknown {
  if (value === null || value === undefined || value === "") return undefined;
  if (Array.isArray(value)) {
    const items = value.map(pruneEmpty).filter((item) => item !== undefined);
    return items.length ? items : undefined;
  }
  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .map(([key, item]) => [key, pruneEmpty(item)] as const)
      .filter(([, item]) => item !== undefined);
    return entries.length ? Object.fromEntries(entries) : undefined;
  }
  return value;
}

const EMPTY_RESULT_TEXTS = new Set(["", "null", "[]", "{}", '""', "no results", "no results found", "none", "n/a"]);

/** True when a tool result carries nothing: blank, null, an empty array or object, or a "no results" message. */
export function isEmptyToolResult(raw: string | null | undefined): boolean {
  if (raw === null || raw === undefined) return true;
  const text = raw.trim().toLowerCase().replace(/[.!\s]+$/, "");
  if (EMPTY_RESULT_TEXTS.has(text)) return true;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed.length === 0;
    if (typeof parsed === "string") return isEmptyToolResult(parsed);
    return typeof parsed === "object" && parsed !== null && Object.keys(parsed).length === 0;
  } catch {
    return false;
  }
}
