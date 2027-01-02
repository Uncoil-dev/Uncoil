/**
 * Switch that keeps message content out of everything the SDK sends.
 * With content capture off, spans keep names, timings, token counts, cost, status, the error type and a safe error code;
 * prompts, answers, tool inputs and outputs, error messages, stack traces and feedback text are left out. Metadata you attach yourself is still sent.
 */
import { readEnv } from "./env";

const FALSE_VALUES = new Set(["false", "0", "no", "off"]);

/** Whether an option turns something off. Plain JavaScript can pass a text such as "false", which is read like the environment variable. */
export function saysOff(option: unknown): boolean {
  if (option === undefined || option === null) return false;
  return typeof option === "string" ? FALSE_VALUES.has(option.trim().toLowerCase()) : !option;
}

/** An explicit option wins; otherwise UNCOIL_CAPTURE_CONTENT decides. Unset or unknown values capture. */
export function resolveCaptureContent(option?: boolean): boolean {
  if (option !== undefined) return option !== null && !saysOff(option);
  return !FALSE_VALUES.has((readEnv("UNCOIL_CAPTURE_CONTENT") ?? "").trim().toLowerCase());
}

// On globalThis, because an app can load both the CommonJS and the ES-module build of this package.
const CONTENT_OFF = Symbol.for("uncoil.contentOff");

/**
 * Keep message text out of everything this process sends, whatever client records it. `init({ captureContent: false })` turns
 * it on, and it stays on until `init({ captureContent: true })`, so a later `init()` or `uninit()` does not send text again.
 */
export function setContentOffForApp(off: boolean): void {
  (globalThis as Record<symbol, unknown>)[CONTENT_OFF] = off;
}

export function contentOffForApp(): boolean {
  return (globalThis as Record<symbol, unknown>)[CONTENT_OFF] === true;
}

const TRUE_VALUES = new Set(["true", "1", "yes", "on"]);

/** An explicit option wins; otherwise UNCOIL_CAPTURE_IMAGES decides. Unset or unknown values send no images. */
export function resolveCaptureImages(option?: boolean): boolean {
  if (option !== undefined) return option === true;
  return TRUE_VALUES.has((readEnv("UNCOIL_CAPTURE_IMAGES") ?? "").trim().toLowerCase());
}

/** An explicit option wins; otherwise UNCOIL_CAPTURE_ALL_TEXT decides. Unset or unknown values leave it off. */
export function resolveCaptureAllText(option?: boolean): boolean {
  if (option !== undefined) return option === true;
  return TRUE_VALUES.has((readEnv("UNCOIL_CAPTURE_ALL_TEXT") ?? "").trim().toLowerCase());
}

/** Whether this setting keeps message content from being sent. */
export function turnsContentOff(name: string, value: string): boolean {
  return name === "UNCOIL_CAPTURE_CONTENT" && FALSE_VALUES.has(value.trim().toLowerCase());
}

/** An explicit option wins; otherwise UNCOIL_DISABLED decides. Unset or unknown values leave the SDK on. */
export function resolveEnabled(option?: boolean): boolean {
  if (option !== undefined) return option;
  return !TRUE_VALUES.has((readEnv("UNCOIL_DISABLED") ?? "").trim().toLowerCase());
}

/** The tool calls that provider wrappers note in metadata, with each call's arguments changed, or left out when `change` returns nothing. */
export function mapToolArguments(toolCalls: unknown[], change: (args: unknown) => unknown): unknown[] {
  return toolCalls.map((call) => {
    if (!call || typeof call !== "object" || !("arguments" in call)) return call;
    const { arguments: args, ...rest } = call as Record<string, unknown>;
    const changed = change(args);
    return changed === undefined ? rest : { ...rest, arguments: changed };
  });
}

/** Of a tool call only the id, name and type are kept: the rest is model-written content, under whatever key a provider puts it. */
function callNames(toolCalls: unknown[]): unknown[] | undefined {
  try {
    return toolCalls.filter((call) => typeof call === "string" || (call && typeof call === "object" && !Array.isArray(call))).map((call) => {
      if (typeof call === "string") return call;
      const source = call as Record<string, unknown>;
      return Object.fromEntries(["id", "name", "type"].map((key) => [key, source[key]]).filter(([, value]) => typeof value === "string"));
    });
  } catch {
    return undefined; // a property that throws when read must not break the caller's agent
  }
}

/** The shape of a class name. An error can carry any text as its name. */
const ERROR_NAME = /^[\p{L}_$][\p{L}\p{N}_$.:-]{0,99}$/u;

/** Return the span without message text. Ingestion needs input or output present, so both stay as empty strings. */
export function stripSpanContent<T extends object>(span: T): T {
  const copy: Record<string, unknown> = { ...span } as Record<string, unknown>;
  delete copy.errorMessage;
  delete copy.stackTrace;
  delete copy.attachments;
  const metadata: Record<string, unknown> = { ...(copy.metadata && typeof copy.metadata === "object" ? copy.metadata : {}) };
  if (Array.isArray(metadata.toolCalls)) metadata.toolCalls = callNames(metadata.toolCalls);
  else delete metadata.toolCalls;
  if (copy.errorType !== undefined && !ERROR_NAME.test(String(copy.errorType))) copy.errorType = "Error";
  return { ...copy, input: "", output: "", metadata: { ...metadata, contentRecorded: false } } as unknown as T;
}

export type SpanPart = "input" | "output" | "error";

/** Return the span without the parts that are only sent with `captureAllText` on. */
export function holdBack<T extends { metadata?: Record<string, unknown> }>(span: T, parts: Set<SpanPart>): T {
  if (parts.size === 3) return stripSpanContent(span);
  const copy: Record<string, unknown> = { ...span };
  if (parts.has("input")) copy.input = "";
  if (parts.has("output")) {
    copy.output = "";
    if (Array.isArray(span.metadata?.toolCalls)) copy.metadata = { ...span.metadata, toolCalls: mapToolArguments(span.metadata.toolCalls, () => undefined) };
  }
  if (parts.has("error")) {
    delete copy.errorMessage;
    delete copy.stackTrace;
  }
  return copy as T;
}

const CODE_PATTERN = /^[A-Z][A-Z0-9_]{1,40}$/;

/**
 * A short, content-free reason for a failure: an HTTP status (100-599) or a Node-style code such as ECONNRESET.
 * Only those two shapes pass, so message text can never ride along, and it is sent whether capture is on or off.
 */
export function safeErrorCode(error: unknown): string | undefined {
  try { return errorCode(error); } catch { return undefined; } // a getter of the app that throws
}

function errorCode(error: unknown): string | undefined {
  if (error === null || typeof error !== "object") return undefined;
  const source = error as Record<string, unknown>;
  const response = source.response && typeof source.response === "object" ? (source.response as Record<string, unknown>) : {};
  for (const value of [source.status, source.statusCode, response.status]) {
    if (typeof value === "number" && Number.isInteger(value) && value >= 100 && value <= 599) return String(value);
  }
  if (typeof source.code === "string" && CODE_PATTERN.test(source.code)) return source.code;
  // Node's fetch says only "fetch failed"; the reason, such as ECONNREFUSED, is the code of its cause.
  const cause = source.cause && typeof source.cause === "object" ? (source.cause as Record<string, unknown>).code : undefined;
  return typeof cause === "string" && CODE_PATTERN.test(cause) ? cause : undefined;
}

/** Add the failure's safe error code to span metadata, when it has one. */
export function withErrorCode(metadata: Record<string, unknown> | undefined, error: unknown): Record<string, unknown> | undefined {
  const code = safeErrorCode(error);
  return code ? { ...metadata, errorCode: code } : metadata;
}

const FEEDBACK_KEYS = ["projectId", "traceId", "spanId", "kind", "name", "value", "dataType", "endUserId", "dedupeKey"];
const NOT_RECORDED = "[not recorded]";

/** Return the feedback with `mask` applied to its text. A category is a name the caller picked, so it stays as it is. */
export function maskFeedbackContent(body: Record<string, unknown>, mask: (text: string) => string): Record<string, unknown> {
  const copy = { ...body };
  for (const key of ["value", "reason", "comment"]) {
    const text = copy[key];
    if (typeof text !== "string" || (key === "value" && copy.dataType === "categorical")) continue;
    copy[key] = mask(text);
    // The server refuses an empty value, which would lose the feedback.
    if (key === "value" && text && !copy[key]) copy[key] = NOT_RECORDED;
  }
  return copy;
}

/**
 * Keep only the known content-free feedback fields, so any text field added later is left out by default.
 * A value that is not a number or a yes or no is replaced unless the score is categorical, because only categories are content-free.
 */
export function stripFeedbackContent<T extends object>(body: T): T {
  const source = body as Record<string, unknown>;
  const copy: Record<string, unknown> = {};
  for (const key of FEEDBACK_KEYS) if (key in source) copy[key] = source[key];
  const { value } = copy;
  if (value != null && typeof value !== "number" && typeof value !== "boolean" && !(typeof value === "string" && copy.dataType === "categorical")) copy.value = NOT_RECORDED;
  return copy as unknown as T;
}
