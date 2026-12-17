import { traceNameConditions } from "./tinybird-groups";
import { previewText } from "@/components/dashboard/tracing/format";
import type { GroupFilters } from "./group-filters";
import { INPUT_PREVIEW_EXPR, sqlString, tinybirdRows } from "./tinybird";
import type { GroupRow } from "./tinybird-groups";
import { findUnhappySignals } from "./unhappy-user";

/** Most runs read per session when looking for unhappy-user signals. */
const RUNS_PER_SESSION = 40;

/** Labels for the given sessions, from each session's user messages in order. One query for the whole page. */
export async function sessionLabels(projectId: string, filters: Pick<GroupFilters, "fromMs" | "toMs" | "traceNames" | "excludedTraceNames">, ids: string[]): Promise<Map<string, string[]>> {
  const labels = new Map<string, string[]>();
  if (!ids.length) return labels;
  const where = [
    `projectId = '${sqlString(projectId)}'`,
    `createdAt >= toDateTime(${Math.floor(filters.fromMs / 1000)})`,
    `createdAt <= toDateTime(${Math.ceil(filters.toMs / 1000)})`,
    `sessionId IN (${ids.map((id) => `'${sqlString(id)}'`).join(", ")})`,
    ...traceNameConditions(projectId, filters),
  ].join(" AND ");
  const rows = await tinybirdRows<{ id: string; input: string }>(
    `SELECT id, input FROM (SELECT sessionId AS id, runId, min(createdAt) AS startedAt, ${INPUT_PREVIEW_EXPR} AS input FROM spans WHERE ${where} GROUP BY id, runId) ORDER BY id, startedAt LIMIT ${RUNS_PER_SESSION} BY id`,
  );
  const messages = new Map<string, string[]>();
  for (const row of rows) {
    const id = String(row.id ?? "");
    messages.set(id, [...(messages.get(id) ?? []), previewText(String(row.input ?? ""))]);
  }
  for (const [id, list] of messages) {
    const found = findUnhappySignals(list).labels;
    if (found.length) labels.set(id, found);
  }
  return labels;
}

/** Adds `labels` to each session row of a list page. Labels are an extra, so a failed lookup leaves the list as it was. */
export async function withSessionLabels<T extends { rows?: GroupRow[] }>(projectId: string, filters: Pick<GroupFilters, "fromMs" | "toMs" | "traceNames" | "excludedTraceNames">, page: T): Promise<T> {
  if (!page.rows?.length) return page;
  const labels = await sessionLabels(projectId, filters, page.rows.map((row) => row.id)).catch(() => new Map<string, string[]>());
  return { ...page, rows: page.rows.map((row) => ({ ...row, labels: labels.get(row.id) ?? [] })) };
}
