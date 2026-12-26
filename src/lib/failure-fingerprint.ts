import { createHash } from "node:crypto";
import { CALL_ENDING } from "./voice-calls/call-ending.ts";

const callEnding = new RegExp(CALL_ENDING);

export type FailureInput = {
  message: string;
  /** Error class, e.g. "TimeoutError". */
  type?: string | null;
  /** Name of the tool or step that failed. */
  tool?: string | null;
};

/**
 * Turns an error into a short id that stays the same when the same cause
 * happens again, so repeated failures can be grouped.
 *
 * What goes into the id: error type, tool name, and the first line of the
 * message, all lower-cased. Only the first line is used because the rest is
 * usually a stack trace that differs between runs.
 *
 * What is removed from the message, because it changes between runs without
 * changing the cause: whether a phone agent claimed it had worked, quoted values (single quotes only when they wrap a
 * value, so apostrophes in words like "can't" stay), uuids, ISO timestamps, file paths, long
 * hex/token-like ids, and every remaining number. Whitespace is collapsed.
 */
export function normalizeFailure({ message, type, tool }: FailureInput): string {
  const firstLine = (message ?? "").split(/\r?\n/).find((l) => l.trim()) ?? "";
  const cleaned = firstLine
    .trim()
    .replace(callEnding, "")
    .replace(/(["`])(?:(?!\1).)*\1/g, "<q>")
    .replace(/(?<![\p{L}\p{N}])'[^']*'(?![\p{L}\p{N}])/gu, "<q>")
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, "<id>")
    .replace(/\d{4}-\d{2}-\d{2}[t ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?z?/gi, "<ts>")
    .replace(/https?:\/\/\S+/gi, "<url>")
    .replace(/(?:[a-z]:)?[\\/](?:[\w.-]+[\\/])+[\w.-]+/gi, "<path>")
    .replace(/\b[a-z]*-?(?=[a-z0-9]*\d)(?=[a-z0-9]*[a-z])[a-z0-9]{12,}\b/gi, "<id>")
    .replace(/\b(?=[\w-]*\d)[a-z]+-[a-z0-9]{6,}\b/gi, "<id>")
    .replace(/\d+(?:\.\d+)?/g, "<n>")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
  return [(type ?? "").trim().toLowerCase(), (tool ?? "").trim().toLowerCase(), cleaned].join("|");
}

/** 12-character hex id for a failure; see {@link normalizeFailure}. */
export function failureFingerprint(input: FailureInput): string {
  return createHash("sha256").update(normalizeFailure(input)).digest("hex").slice(0, 12);
}
