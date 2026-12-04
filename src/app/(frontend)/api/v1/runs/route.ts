
import { reportHandledError } from "@/lib/crash-report";
import { projectForApiKeyRequest } from "@/lib/api-key-auth";
import { redactString } from "@/lib/redaction";
import { listTraces } from "@/lib/tinybird";
import { decodeCursor, encodeCursor } from "./cursor";

const STATUSES = { any: "all", failed: "error", succeeded: "healthy" } as const;

const PAGE_SIZE = 20;

function intParam(value: string | null, fallback: number, min: number, max: number) {
  if (value === null) return fallback;
  if (!/^\d+$/.test(value)) return null;
  const parsed = Number(value);
  return parsed >= min && parsed <= max ? parsed : null;
}

/** Read-only list of the key's own project runs, newest first. */
export async function GET(request: Request) {
  const auth = await projectForApiKeyRequest(request);
  if ("error" in auth) return auth.error;

  const search = new URL(request.url).searchParams;
  const status = search.get("status") ?? "any";
  const limit = intParam(search.get("limit"), 10, 1, 20);
  const sinceMinutes = intParam(search.get("sinceMinutes"), 1440, 1, 10080);
  const agentName = search.get("agentName")?.trim().slice(0, 200);
  const cursorParam = search.get("cursor");
  const cursor = cursorParam === null ? undefined : decodeCursor(cursorParam);
  if (!(status in STATUSES) || limit === null || sinceMinutes === null || cursor === null) {
    return Response.json({ error: "Invalid query. status: any|failed|succeeded, limit: 1-20, sinceMinutes: 1-10080, cursor: value from next_cursor." }, { status: 400 });
  }

  const toMs = cursor?.toMs ?? Date.now();
  const fromMs = cursor?.fromMs ?? toMs - sinceMinutes * 60_000;
  const offset = cursor?.offset ?? 0;
  try {
    const filters = {
        fromMs,
        toMs,
        status: STATUSES[status as keyof typeof STATUSES],
        facets: agentName ? { traceName: [agentName] } : undefined,
        sort: "startedAt",
        direction: "desc",
        pageSize: PAGE_SIZE,
    } as const;
    // Fixed-size pages keep offsets stable between requests; a window that straddles two pages reads both.
    const firstPage = Math.floor(offset / PAGE_SIZE);
    const pages = offset % PAGE_SIZE + limit > PAGE_SIZE ? [firstPage, firstPage + 1] : [firstPage];
    const results = await Promise.all(pages.map((page) => listTraces(auth.projectId, { ...filters, page }, { extras: ["firstErrorMessage"] })));
    const rows = results.flatMap((result) => result.rows).slice(offset % PAGE_SIZE, offset % PAGE_SIZE + limit);
    const total = results[0]?.total ?? 0;
    const nextOffset = offset + rows.length;
    const runs = rows.map((row) => ({
      runId: row.runId,
      name: row.traceName,
      status: Number(row.errorCount) > 0 ? "failed" : "succeeded",
      startedAt: row.startedAt,
      durationMs: Number(row.durationMs),
      spanCount: Number(row.spanCount),
      totalCostUsd: Number(row.totalCostUsd),
      totalTokens: Number(row.inputTokens) + Number(row.outputTokens),
      firstError: row.firstErrorMessage ? redactString(String(row.firstErrorMessage), auth.redactionRules?.length ? auth.redactionRules : undefined) : null,
    }));
    return Response.json({ runs, next_cursor: rows.length > 0 && nextOffset < total ? encodeCursor({ offset: nextOffset, fromMs, toMs }) : null });
  } catch (error) {
    await reportHandledError("GET /api/v1/runs", error);
    return Response.json({ error: "Run data is temporarily unavailable. Try again in a moment." }, { status: 503 });
  }
}
