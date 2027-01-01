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

/** Most image previews shown under one payload. */
export const PAYLOAD_IMAGE_LIMIT = 4;
/** Longest image source accepted; larger data URIs are skipped to keep the page light. */
const PAYLOAD_IMAGE_SRC_MAX_CHARS = 2_000_000;

const DATA_IMAGE = /data:image\/(?:png|jpe?g|webp|gif);base64,[A-Za-z0-9+/_-]+={0,2}/g;
const HTTPS_IMAGE = /https:\/\/[^\s"'<>\\)]+?\.(?:png|jpe?g|webp|gif)(?:\?[^\s"'<>\\)]*)?(?=$|[\s"'<>\\)])/gi;

/**
 * Image sources found in a payload's text: base64 data URIs and https image
 * links of safe raster types. SVG and other types are ignored because they can
 * carry script. Results are unique, in order of appearance, and capped.
 */
export function extractPayloadImages(text: string, limit: number = PAYLOAD_IMAGE_LIMIT): string[] {
  const found: { at: number; src: string }[] = [];
  for (const re of [DATA_IMAGE, HTTPS_IMAGE]) {
    for (const match of text.matchAll(re)) {
      if (match[0].length <= PAYLOAD_IMAGE_SRC_MAX_CHARS) found.push({ at: match.index ?? 0, src: match[0] });
    }
  }
  found.sort((a, b) => a.at - b.at);
  return [...new Set(found.map((f) => f.src))].slice(0, limit);
}

const TRUNCATION_NOTE = /… \[truncated (\d+) chars\]/g;

/** Number of characters the SDK left out of a payload, read from its "… [truncated N chars]" notes; null when the text was not cut. */
export function truncatedChars(text: string): number | null {
  const notes = [...text.matchAll(TRUNCATION_NOTE)];
  return notes.length ? notes.reduce((sum, note) => sum + Number(note[1]), 0) : null;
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
