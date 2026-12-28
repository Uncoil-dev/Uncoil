import { NextRequest, NextResponse } from "next/server";
import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { getAuthedConvexClient } from "@/lib/convex-server";
import { applyResolutions, type ResolvedAtBySignature } from "@/lib/error-group-resolution";
import { reportHandledError } from "@/lib/crash-report";
import { withFixChecks } from "@/lib/fix-check";
import { denyProjectAccess } from "@/lib/project-route-access";
import { hideGroupSecrets, hideListSecrets } from "@/lib/stored-secrets";
import { listTraces, traceErrorGroups, traceFacets, traceHistogram, traceStats } from "@/lib/tinybird";
import { resolveTraceFlowFilters } from "@/lib/tinybird";
import { facetValues, invalidTraceParam, parseTraceFilters } from "@/lib/trace-filters";


export async function GET(request: NextRequest, { params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  // The list polls every few seconds; skip the Convex token and access round trips after a recent success.
  const denied = await denyProjectAccess(request, projectId);
  if (denied) return denied;

  const invalid = invalidTraceParam(request.nextUrl.searchParams);
  if (invalid) return NextResponse.json({ error: `Invalid query parameter: ${invalid}.` }, { status: 400 });
  const parsed = parseTraceFilters(request.nextUrl.searchParams);
  const search = request.nextUrl.searchParams;
  const startedAt = Date.now();
  try {
    const filters = await resolveTraceFlowFilters(projectId, parsed);
    // facets=only: just the filter counts, so the list request does not wait for the slowest summary.
    if (search.get("facets") === "only") {
      const facets = await traceFacets(projectId, filters);
      return NextResponse.json({ facets, range: { from: filters.fromMs, to: filters.toMs } }, { headers: { "Server-Timing": `traces;dur=${Date.now() - startedAt}` } });
    }
    // rows=only: just the runs, for a page that looks for new ones and shows no totals or chart.
    if (search.get("rows") === "only") {
      const { rows } = await listTraces(projectId, filters);
      return NextResponse.json({ rows: await hideListSecrets(projectId, rows) }, { headers: { "Server-Timing": `traces;dur=${Date.now() - startedAt}` } });
    }
    const wantsErrors = search.get("errors") === "1";
    const showResolved = search.get("showResolved") === "1";
    // Resolve times load alongside the trace queries; a failure leaves the groups unfiltered.
    const resolvedPromise = wantsErrors ? loadResolutions(projectId) : null;
    const [list, histogram, stats, facets, errorGroups] = await Promise.all([
      listTraces(projectId, filters, { extras: facetValues(search.get("extras")), meta: facetValues(search.get("meta")) }),
      traceHistogram(projectId, filters),
      traceStats(projectId, filters),
      search.get("facets") === "1" ? traceFacets(projectId, filters) : null,
      resolvedPromise ? resolvedPromise.then(async (resolvedAt) => {
        const found = await traceErrorGroups(projectId, filters, showResolved ? {} : resolvedAt);
        const groups = await withFixChecks(projectId, applyResolutions(found.groups, resolvedAt, true), resolvedAt, {
          onError: (error) => reportHandledError("GET /api/projects/[projectId]/traces fix check", error),
        });
        return { ...found, groups: await hideGroupSecrets(projectId, groups) };
      }) : null,
    ]);
    const tookMs = Date.now() - startedAt;
    if (tookMs > 3_000) console.warn(`[slow] trace list took ${tookMs} ms (${list.total} traces)`);
    const rows = await hideListSecrets(projectId, list.rows);
    return NextResponse.json({ ...list, rows, histogram, stats, facets, errorGroups, range: { from: filters.fromMs, to: filters.toMs } }, { headers: { "Server-Timing": `traces;dur=${tookMs}` } });
  } catch (error) {
    await reportHandledError("GET /api/projects/[projectId]/traces", error);
    return NextResponse.json({ error: "Trace data is temporarily unavailable. Try again in a moment." }, { status: 503 });
  }
}

/** Resolve times for the project; reports and returns none when the lookup fails so the trace list still loads. */
async function loadResolutions(projectId: string): Promise<ResolvedAtBySignature> {
  try {
    const convex = await getAuthedConvexClient();
    return await convex.query(api.errorGroups.listResolved, { projectId: projectId as Id<"projects"> });
  } catch (error) {
    await reportHandledError("GET /api/projects/[projectId]/traces resolutions", error);
    return {};
  }
}

