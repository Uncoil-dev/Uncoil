/**
 * Pulls inline images out of a prompt so the trace viewer can show them.
 * Image data moves into span attachments and the prompt keeps a short `uncoil-image:<n>` reference, so the input text stays readable and small.
 * Images over the size limits are replaced by a note with their size, never sent.
 */

export interface ImageAttachment {
  kind: "image";
  mediaType?: string;
  /** Base64 data, without a `data:` prefix. Absent when the image was left out. */
  data?: string;
  /** Size of the original base64 text in characters. */
  bytes: number;
  omitted?: "too_large" | "too_many" | "disabled";
}

/** Largest single image (base64 characters) that is sent. */
export const MAX_IMAGE_CHARS = 150_000;
/** Most images sent for one span. */
export const MAX_IMAGES_PER_SPAN = 4;
/** Most base64 characters sent for one span, all images together. */
export const MAX_IMAGE_TOTAL_CHARS = 400_000;

const MAX_DEPTH = 8;
const DATA_URI = /^data:(image\/[a-z0-9.+-]+);base64,([\s\S]*)$/i;

export const IMAGE_REF_PREFIX = "uncoil-image:";

export const IMAGE_NOTE = "[image not sent]";

/** Case-insensitive source for a pattern that also has case-sensitive parts. */
const anyCase = (source: string) => source.replace(/[a-z]/g, (c) => `[${c}${c.toUpperCase()}]`);
const GAP = String.raw`(?:\s|\\{1,4}[nrt]){0,40}`;
const list = (...bytes: string[]) => bytes.join(`${GAP},${GAP}`);

/** How image data starts in a text, what it goes on with and how long it must be to count. Runs are matched in pieces, because one long match overflows the stack of the regex engine. */
const BASE64_RUN = /(?:[\w+/=%-]|\\{1,4}\/){1,4000}/y;
/** The next line of wrapped base64, or the next text in a list of base64 pieces. */
const BASE64_NEXT = /(?:\\{1,4}[nr]|[\r\n])(?:\\{1,4}[nrt]|\s){0,200}(?=[\w+/=%-]{20})|\\{0,4}["']\s{0,20},\s{0,20}\\{0,4}["'](?=[\w+/=-]{60})/y;
const SHAPES: Array<{ head: RegExp; run: RegExp; next?: RegExp; close?: string; min: number }> = [
  { head: new RegExp(anyCase(String.raw`data(?::|%3a)image(?:\\{0,4}\/|%2f)`) + String.raw`[\w.+-]{1,40}(?:%2[bB][\w.+-]{1,40})?(?:(?:;|%3[bB])(?:[\w.+-]|=|%3[dD]){1,60}?){0,4}(?:,|%2[cC])`, "g"), run: BASE64_RUN, next: BASE64_NEXT, min: 1 },
  // PNG, JPEG, GIF, WebP, AVIF and HEIC, TIFF, BMP
  { head: /iVBORw0KGg|(?:\\{0,4}\/|_)9j(?:\\{0,4}\/|_)|R0lGOD|UklGR[\w+/-]{6}XRUJQ|AAAA[\w+/-]GZ0eXB[\w+/-]{4}|SUkqA|TU0AK|Qk[\w+/-]{6}AAAA/g, run: BASE64_RUN, next: BASE64_NEXT, min: 40 },
  { head: new RegExp(String.raw`\[${GAP}(?:${[list("137", "80", "78", "71"), list("255", "216", "255"), list("71", "73", "70", "56"), list("82", "73", "70", "70")].join("|")})(?=\D)`, "g"), run: /(?:[\d,\s]|\\{1,4}[nrt]){1,4000}/y, close: "]", min: 40 },
  { head: /\{\s{0,20}\\{0,4}"0\\{0,4}":\s?(?:137|255|71|82),\s{0,20}\\{0,4}"1\\{0,4}":\s?(?:80|216|73)(?=\D)/g, run: /(?:["\d,:\s]|\\{1,4}["nrt]){1,4000}/y, close: "}", min: 40 },
  { head: new RegExp(anyCase("89504e470d0a1a0a|ffd8ff[cde][0-9a-f]|474946383[79]61|52494646[0-9a-f]{8}57454250"), "g"), run: /[0-9a-fA-F]{1,4000}/y, min: 100 },
];

/** Replaces image data inside a text with a short note. Known file types are recognised by how they start. */
export function hideImageData(text: string): string {
  if (text.length < 24) return text;
  for (const { head, run, next, close, min } of SHAPES) {
    let out = "";
    let last = 0;
    let svgEnds = true;
    head.lastIndex = 0;
    for (let match = head.exec(text); match; match = head.exec(text)) {
      const start = head.lastIndex;
      let end = start;
      if (svgEnds && /svg/i.test(match[0]) && /^\s*(?:<|%3c)/i.test(text.slice(start, start + 20))) {
        const closing = /<\\{0,4}\/svg>|%3c(?:\/|%2f)svg(?:>|%3e)/gi;
        closing.lastIndex = start;
        svgEnds = closing.test(text);
        if (svgEnds) end = closing.lastIndex;
      }
      while (end < text.length) {
        run.lastIndex = end;
        if (run.test(text)) { end = run.lastIndex; continue; }
        if (!next) break;
        next.lastIndex = end;
        if (!next.test(text)) break;
        end = next.lastIndex;
      }
      if (end - start < min) continue;
      // Keep the brackets and quote the note like the text around it, so JSON stays valid.
      const quote = close ? /\\{0,4}"/.exec(match[0])?.[0] ?? jsonQuote(text, match.index) : "";
      if (close === "}" && text[end] === close) end++;
      out += text.slice(last, match.index) + (close === "]" ? "[" : "") + quote + IMAGE_NOTE + quote;
      last = head.lastIndex = end;
    }
    if (last) text = out + text.slice(last);
  }
  return text;
}

/** The quote mark that JSON uses at this place, with the backslashes it has when the JSON is inside other JSON. */
function jsonQuote(text: string, at: number): string {
  const before = /(?<!\\)(\\{0,16})"([^"\\]*)$/.exec(text.slice(Math.max(0, at - 200), at));
  if (!before) return '"';
  // Right after an opening quote the list is the start of a text, so its own quotes are one level deeper.
  return "\\".repeat(before[2].trim() ? before[1].length : before[1].length * 2 + 1) + '"';
}

const isImageStart = (bytes: ArrayLike<unknown>) => {
  const [a, b, c, d] = [bytes[0], bytes[1], bytes[2], bytes[3]];
  return (a === 137 && b === 80 && c === 78 && d === 71) || (a === 255 && b === 216 && c === 255) || (a === 71 && b === 73 && c === 70 && d === 56) || (a === 82 && b === 73 && c === 70 && d === 70 && bytes[8] === 87);
};
const DATA_KEYS = new Set(["data", "image", "blob", "base64", "b64_json", "bytes", "file_data"]);
const MIME_KEYS = ["mimeType", "mime_type", "mediaType", "media_type", "contentType", "content_type"];

/** For a JSON replacer: `value` without image data, whatever object it came in. `holder[key]` is the value before its own toJSON ran. */
export function withoutImage(holder: unknown, key: string, value: unknown): unknown {
  const raw = (holder as Record<string, unknown> | undefined)?.[key];
  if (raw instanceof ArrayBuffer || raw instanceof DataView || raw instanceof Uint8Array || raw instanceof Uint8ClampedArray) {
    return raw instanceof Uint8Array && isImageStart(raw) ? IMAGE_NOTE : `[${raw.byteLength} bytes not sent]`;
  }
  if (typeof value === "string") {
    if (value.length >= 100 && DATA_KEYS.has(key) && isRecord(holder) && !/^(?:[a-z][\w+.-]{1,20}:\/\/|uncoil-image:)/i.test(value)
      && (holder.type === "image" || MIME_KEYS.some((name) => typeof holder[name] === "string" && /^image\//i.test(holder[name] as string)))) return IMAGE_NOTE;
    return hideImageData(value);
  }
  if (Array.isArray(value) && value.length > 1) {
    if (value.length >= 40 && isImageStart(value)) return IMAGE_NOTE;
    // An image cut into a list of base64 pieces: only the first piece shows what it is.
    if (typeof value[0] === "string" && typeof value[1] === "string") {
      let inside = false;
      return value.map((item) => {
        if (typeof item !== "string") { inside = false; return item; }
        if (inside && /^[\w+/=-]{20}/.test(item) && !/[^\w+/=\s-]/.test(item)) return IMAGE_NOTE;
        const clean = hideImageData(item);
        inside = clean !== item && clean.endsWith(IMAGE_NOTE);
        return clean;
      });
    }
  }
  return value;
}

export function extractImages(value: unknown, options: { keep?: boolean } = {}): { value: unknown; images: ImageAttachment[] } {
  const keep = options.keep !== false;
  const images: ImageAttachment[] = [];
  let total = 0;
  let kept = 0;

  const add = (mediaType: string | undefined, data: string): string => {
    const bytes = data.length;
    const index = images.length;
    let omitted: ImageAttachment["omitted"];
    if (!keep) omitted = "disabled";
    else if (bytes > MAX_IMAGE_CHARS) omitted = "too_large";
    else if (kept >= MAX_IMAGES_PER_SPAN || total + bytes > MAX_IMAGE_TOTAL_CHARS) omitted = "too_many";
    if (!omitted) { total += bytes; kept++; }
    images.push(omitted ? { kind: "image", mediaType, bytes, omitted } : { kind: "image", mediaType, data, bytes });
    return `${IMAGE_REF_PREFIX}${index}`;
  };

  const walk = (node: unknown, depth: number, seen: WeakSet<object>): unknown => {
    if (node === null || typeof node !== "object" || depth > MAX_DEPTH) return node;
    if (seen.has(node)) return node;
    if (Array.isArray(node)) {
      seen.add(node);
      return node.map((item) => walk(item, depth + 1, seen));
    }
    const proto = Object.getPrototypeOf(node);
    if (proto !== Object.prototype && proto !== null) return node;
    seen.add(node);
    const part = node as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(part)) out[key] = child;

    // Anthropic: { type: "image", source: { type: "base64", media_type, data } }
    if (part.type === "image" && isRecord(part.source) && part.source.type === "base64" && typeof part.source.data === "string") {
      out.source = { ...part.source, data: add(asString(part.source.media_type), part.source.data) };
      return out;
    }
    // Gemini: { inlineData: { mimeType, data } }
    if (isRecord(part.inlineData) && typeof part.inlineData.data === "string" && /^image\//i.test(asString(part.inlineData.mimeType) ?? "")) {
      out.inlineData = { ...part.inlineData, data: add(asString(part.inlineData.mimeType), part.inlineData.data) };
      return out;
    }
    // OpenAI chat: { type: "image_url", image_url: "data:..." | { url: "data:..." } }; Responses: { type: "input_image", image_url: "data:..." }
    if (part.type === "image_url" || part.type === "input_image") {
      const field = part.image_url;
      if (typeof field === "string") {
        const match = DATA_URI.exec(field);
        if (match) out.image_url = add(match[1], match[2]);
        return out;
      }
      if (isRecord(field) && typeof field.url === "string") {
        const match = DATA_URI.exec(field.url);
        if (match) out.image_url = { ...field, url: add(match[1], match[2]) };
        return out;
      }
    }
    for (const [key, child] of Object.entries(part)) out[key] = walk(child, depth + 1, seen);
    return out;
  };

  return { value: walk(value, 0, new WeakSet()), images };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

/** The attachment with its picture left out, for when captureImages is off. */
export function withoutImageData<T>(item: T): T {
  return item && typeof item === "object" && "data" in item ? { ...item, data: undefined, omitted: "disabled" } : item;
}
