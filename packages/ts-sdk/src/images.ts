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

const LINE_BREAK = String.raw`(?:\\{1,4}[nr]|\s)`;
/** Image data in serialised text, whatever object it came in. Known file types are recognised by how they start, as base64 or as a list of bytes. */
const IMAGE_TEXT: RegExp[] = [
  /data:image\/[\w.+-]{1,40}(?:;[\w=.+-]{1,60}){0,4},[^\s"'\\<>]+/gi,
  // PNG, JPEG, GIF, WebP, AVIF and HEIC, TIFF, BMP
  new RegExp(String.raw`(?:iVBORw0KGgo|[/_]9j[/_]|R0lGOD|UklGR[\w+/-]{6}XRUJQ|AAAA[\w+/-]GZ0eXB[\w+/-]{4}|SUkqA|TU0AK|Qk[\w+/-]{6}AAAA)[\w+/=-]{40,}(?:${LINE_BREAK}+[\w+/=-]{20,})*`, "g"),
  /\[(?:137,80,78,71|255,216,255|71,73,70,56|82,73,70,70,\d+,\d+,\d+,\d+,87,69,66,80),[\d,]+\]?/g,
  /\{\\*"0\\*":(?:137,\\*"1\\*":80|255,\\*"1\\*":216|71,\\*"1\\*":73),(?:\\*"\d+\\*":\d+,?)+\}?/g,
];

/** Replaces the image data in a serialised input or output, for when image capture is off. */
export function hideImageData(text: string): string {
  for (const pattern of IMAGE_TEXT) text = text.replace(pattern, "[image not sent]");
  return text;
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
