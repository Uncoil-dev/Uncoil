import { sqlString, tinybirdRows } from "./tinybird";

const WINDOW_DAYS = 90;

/** The environments a project sent traces from in the last 90 days, busiest first, for the top bar switch. */
export async function listEnvironments(projectId: string) {
  const rows = await tinybirdRows<{ environment: string; runs: number | string }>(`
    SELECT environment, uniqExact(runId) AS runs FROM spans
    WHERE projectId = '${sqlString(projectId)}' AND createdAt >= now() - INTERVAL ${WINDOW_DAYS} DAY AND environment != ''
    GROUP BY environment ORDER BY runs DESC, environment LIMIT 20`);
  return rows.map((row) => ({ value: String(row.environment), runs: Number(row.runs) || 0 }));
}
