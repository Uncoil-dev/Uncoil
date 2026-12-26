import { isAuthenticated } from "@/lib/auth-server";
import { NextRequest, NextResponse } from "next/server";

import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { accessKey, hasRecentAccess, rememberAccess } from "@/lib/access-cache";
import { getAuthedConvexClient } from "@/lib/convex-server";
import {
  getJsonCache,
  isFreshCache,
  setJsonCache,
  withCacheReason,
} from "@/lib/redis-cache";
import { spansKey } from "@/lib/run-cache-keys";
import { analyticsBackend, getSpansForRun, type SpanRow } from "@/lib/tinybird";
import { hideErrorSecrets, type ErrorText } from "@/lib/stored-secrets";
import { normalizeSpan } from "./normalize-span";

type SpansCachePayload = {
  spans: SpanRow[];
  unavailable?: boolean;
  meta: {
    source: string;
    cacheStatus: string;
    reason?: string | null;
    updatedAt: number | null;
    ageMs: number | null;
  };
};

const RUNNING_SPANS_FRESH_MS = 30 * 1000;
const TERMINAL_SPANS_FRESH_MS = 24 * 60 * 60 * 1000;
const REDIS_STALE_TTL_SECONDS = 24 * 60 * 60;

/** Every answer that carries steps goes out through here, cached copies too, so none shows a stored secret. */
async function respond<T extends { spans: ErrorText[] }>(projectId: string, payload: T) {
  return NextResponse.json({ ...payload, spans: await hideErrorSecrets(projectId, payload.spans) });
}

async function readSpans(
  req: NextRequest,
  { params }: { params: Promise<{ projectId: string; runId: string }> },
) {
  const { projectId, runId } = await params;
  // Open trace panels poll with live=1. After a recent successful read by the same session, read the spans
  // straight from analytics: no Convex token, access query, cache mutation or Redis write per poll.
  const key = accessKey(req, "run", projectId, runId);
  if (req.nextUrl.searchParams.get("live") === "1" && hasRecentAccess(key)) {
    try {
      const spans = (await getSpansForRun(runId, projectId)).map(normalizeSpan);
      return await respond(projectId, { spans, meta: { source: "analytics", cacheStatus: "live", reason: "live_poll", updatedAt: Date.now(), ageMs: 0 } });
    } catch (error) {
      console.error("Live span read failed:", error);
      return NextResponse.json({ error: "Step data is temporarily unavailable." }, { status: 503 });
    }
  }

  // Opening a trace from the Tracing list: the list request checked this session's access to the project
  // within the last minute (denyProjectAccess), so self-hosted ClickHouse is read directly, the same way the
  // list itself is, without a Convex token, run lookup or cache write. Tinybird keeps the budgeted path below.
  if (
    req.nextUrl.searchParams.get("refresh") !== "manual" &&
    analyticsBackend() === "clickhouse" &&
    hasRecentAccess(accessKey(req, "project", projectId))
  ) {
    try {
      const spans = (await getSpansForRun(runId, projectId)).map(normalizeSpan);
      return await respond(projectId, { spans, meta: { source: "analytics", cacheStatus: "fresh", reason: "recent_access", updatedAt: Date.now(), ageMs: 0 } });
    } catch (error) {
      console.error("Direct span read failed, using the cached path:", error);
    }
  }

  if (!(await isAuthenticated())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const refresh = req.nextUrl.searchParams.get("refresh") === "manual"
    ? "manual"
    : "normal";
  const convex = await getAuthedConvexClient();
  const convexProjectId = projectId as Id<"projects">;
  const redisKey = spansKey(projectId, runId);
  let accessConfirmed = false;

  try {
    const run = await convex.query(api.agentRuns.getByRunIdForViewer, {
      projectId: convexProjectId,
      runId,
    });

    if (!run) {
      return NextResponse.json({ error: "Run not found" }, { status: 404 });
    }
    accessConfirmed = true;
    rememberAccess(key);

    const redisCache = await getJsonCache<SpansCachePayload>(redisKey);
    if (refresh === "normal" && redisCache) {
      const ttl =
        run.status === "running"
          ? RUNNING_SPANS_FRESH_MS
          : TERMINAL_SPANS_FRESH_MS;
      if (isFreshCache(redisCache, ttl)) {
        return await respond(
          projectId,
          withCacheReason(redisCache, "cache_fresh", "fresh"),
        );
      }

      if (run.status === "running") {
        return await respond(
          projectId,
          withCacheReason(redisCache, "running_manual_only", "stale"),
        );
      }
    }

    // The daily read budget protects Tinybird's free-plan request limit; self-hosted ClickHouse has none.
    const reservation = analyticsBackend() === "clickhouse" ? { allowed: true as const } : await convex.mutation(
      api.analyticsCache.reserveRunSpanRefresh,
      {
        projectId: convexProjectId,
        runId,
        runStatus: run.status,
        refresh,
      },
    );

    if (!reservation.allowed) {
      if (reservation.cache) {
        const fallback = {
          ...reservation.cache,
          meta: {
            ...reservation.cache.meta,
            reason: reservation.reason,
          },
        };
        await setJsonCache(redisKey, fallback, REDIS_STALE_TTL_SECONDS);
        return await respond(projectId, fallback);
      }

      if (redisCache) {
        return await respond(
          projectId,
          withCacheReason(redisCache, reservation.reason, "stale"),
        );
      }

      return NextResponse.json({
        spans: [],
        unavailable: true,
        meta: {
          source: "none",
          cacheStatus: "unavailable",
          reason: reservation.reason,
          updatedAt: null,
          ageMs: null,
        },
      });
    }

    const spans = (await getSpansForRun(runId, projectId)).map(normalizeSpan);
    // The Convex cache validates a fixed span shape; newer analytics columns (session, user, tags...)
    // are returned to the client but not stored in the cache document.
    const cached = await convex.mutation(api.analyticsCache.upsertRunSpanCache, {
      projectId: convexProjectId,
      runId,
      runStatus: run.status,
      spans: spans.map(cacheableSpan),
      refresh,
    });

    const response = {
      ...cached,
      spans,
      meta: {
        ...cached.meta,
        reason: refresh === "manual" ? "manual_refresh" : "cache_miss",
      },
    };
    await setJsonCache(redisKey, response, REDIS_STALE_TTL_SECONDS);
    return await respond(projectId, response);
  } catch (error) {
    console.error("Failed to fetch spans:", error);
    try {
      const cache = await convex.query(api.analyticsCache.getRunSpanCache, {
        projectId: convexProjectId,
        runId,
      });

      if (cache) {
        const fallback = {
          ...cache,
          unavailable: true,
          meta: {
            ...cache.meta,
            cacheStatus: "stale",
            reason: "tinybird_error",
          },
        };
        await setJsonCache(redisKey, fallback, REDIS_STALE_TTL_SECONDS);
        return await respond(projectId, fallback);
      }
    } catch (cacheError) {
      console.error("Failed to read span cache from Convex:", cacheError);
    }

    // Redis has no access check of its own, so it only answers once the run check above has passed.
    const redisCache = accessConfirmed ? await getJsonCache<SpansCachePayload>(redisKey) : null;
    if (redisCache) {
      return await respond(
        projectId,
        withCacheReason(redisCache, "tinybird_error", "stale"),
      );
    }

    return NextResponse.json({
      spans: [],
      unavailable: true,
      meta: {
        source: "none",
        cacheStatus: "unavailable",
        reason: "tinybird_error",
        updatedAt: null,
        ageMs: null,
      },
    });
  }
}

const CACHE_FIELDS = [
  "spanId", "runId", "projectId", "spanType", "input", "output", "attachments", "latencyMs", "costUsd",
  "modelId", "toolName", "parentSpanId", "metadata", "inputTokens", "outputTokens", "ttftMs", "retryCount",
  "errorType", "errorMessage", "isStreamChunk", "streamSequence", "streamFinal", "payloadFormat",
  "stackTrace", "timedOut", "timeoutMs", "createdAt",
] as const;

function cacheableSpan<T extends object>(span: T): T {
  const source = span as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const key of CACHE_FIELDS) if (source[key] !== undefined) out[key] = source[key];
  // ClickHouse/Tinybird JSON can return 64-bit or Bool columns as strings or 0/1; Convex validates strictly.
  for (const key of ["latencyMs", "costUsd", "inputTokens", "outputTokens", "ttftMs", "retryCount", "streamSequence", "timeoutMs"]) {
    if (out[key] !== undefined) out[key] = Number(out[key]);
  }
  for (const key of ["isStreamChunk", "streamFinal", "timedOut"]) {
    if (out[key] !== undefined) out[key] = out[key] === true || out[key] === 1 || out[key] === "1" || out[key] === "true";
  }
  return out as T;
}

const SORT_FIELDS = { startedAt: "createdAt", durationMs: "latencyMs", cost: "costUsd" } as const;
const MAX_SPAN_LIMIT = 10000;

function spanSortValue(span: Record<string, unknown>, field: string): number {
  const value = span[field];
  const parsed = typeof value === "string" && field === "createdAt" ? Date.parse(value) : Number(value);
  return Number.isNaN(parsed) ? 0 : parsed;
}

type ListContext = { params: Promise<{ projectId: string; runId: string }> };

/** Lists a run's spans. Optional `sort` (startedAt | durationMs | cost), `direction` (asc | desc) and `limit` shape the response only. */
export async function GET(req: NextRequest, context: ListContext) {
  const query = req.nextUrl.searchParams;
  const sort = query.get("sort");
  const direction = query.get("direction");
  const limitParam = query.get("limit");

  if (sort !== null && !(sort in SORT_FIELDS)) {
    return NextResponse.json({ error: "sort must be one of: startedAt, durationMs, cost." }, { status: 400 });
  }
  if (direction !== null && direction !== "asc" && direction !== "desc") {
    return NextResponse.json({ error: "direction must be asc or desc." }, { status: 400 });
  }
  if (direction !== null && sort === null) {
    return NextResponse.json({ error: "direction requires sort." }, { status: 400 });
  }
  let limit: number | null = null;
  if (limitParam !== null) {
    limit = /^\d+$/.test(limitParam) ? Number(limitParam) : NaN;
    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_SPAN_LIMIT) {
      return NextResponse.json({ error: `limit must be an integer from 1 to ${MAX_SPAN_LIMIT}.` }, { status: 400 });
    }
  }

  const response = await readSpans(req, context);
  if ((sort === null && limit === null) || !response.ok) return response;

  const body = (await response.json()) as { spans?: Record<string, unknown>[] };
  let spans = body.spans ?? [];
  if (sort !== null) {
    const field = SORT_FIELDS[sort as keyof typeof SORT_FIELDS];
    const sign = direction === "desc" ? -1 : 1;
    spans = [...spans].sort((a, b) => sign * (spanSortValue(a, field) - spanSortValue(b, field)));
  }
  if (limit !== null) spans = spans.slice(0, limit);
  return NextResponse.json({ ...body, spans });
}
