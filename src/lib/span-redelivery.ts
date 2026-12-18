import { sqlString, tinybirdRows } from "./tinybird";

/** How long the ingest claim in Redis remembers a span it stored. */
export const SEEN_SPAN_TTL_SECONDS = 24 * 60 * 60;

/**
 * Whether ingest must ask storage if a span is already there. The Redis claim answers for spans it saw in the last
 * day. It cannot answer while Redis is down, or for a span older than that: the SDKs resend spans they kept on disk
 * for up to 7 days after a crash. A fresh span with Redis up never costs a lookup.
 */
export function needsStorageCheck(createdAt: string, redisAnswered: boolean, now = Date.now()) {
  const created = Date.parse(createdAt);
  return !redisAnswered || !Number.isFinite(created) || created < now - SEEN_SPAN_TTL_SECONDS * 1000;
}

/** True when ClickHouse already holds this span (same identity as the Redis claim). False if the lookup fails, so the span is stored. */
export async function spanStored(projectId: string, span: { runId: string; spanId: string; streamSequence?: number; createdAt: string }) {
  try {
    const rows = await tinybirdRows<{ found: number }>(`SELECT 1 AS found FROM spans
      WHERE projectId = '${sqlString(projectId)}' AND runId = '${sqlString(span.runId)}' AND spanId = '${sqlString(span.spanId)}'
        AND streamSequence = ${Math.max(0, Math.floor(Number(span.streamSequence) || 0))}
        AND createdAt = parseDateTimeBestEffort('${sqlString(span.createdAt)}') LIMIT 1`);
    return rows.length > 0;
  } catch (error) {
    console.warn("Could not check storage for a resent span:", error);
    return false;
  }
}
