import { parsePayload } from "@/components/dashboard/tracing/format";

type JsonlSpan = { spanId: string; createdAt: string; input?: string; output?: string; metadata?: string };

/**
 * Serializes spans as JSON Lines: one object per line, ordered by start time,
 * with stored payload strings decoded. JSON.stringify escapes newlines inside
 * strings, so every record stays on a single line.
 */
export function spansToJsonl(runId: string, spans: readonly JsonlSpan[]): string {
  const ordered = [...spans].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return ordered
    .map((span) => JSON.stringify({ runId, ...span, input: parsePayload(span.input), output: parsePayload(span.output), metadata: parsePayload(span.metadata) }) + "\n")
    .join("");
}
