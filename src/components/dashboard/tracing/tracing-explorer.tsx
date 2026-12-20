"use client";
import { EXPORT_PAGE_SIZE, collectExportRows } from "./export-pages";
import { PageTitle } from "@/components/dashboard/page-title";
import { useStarred } from "./starred";
import { SavedViews } from "./saved-views";
import { DEMO_BASE_PATH, DEMO_PROJECT_ID } from "@/lib/demo/demo-config";
import { columnsFromUrl } from "@/lib/saved-view-state";

import { useCallback, useEffect, useMemo, useRef, useState, type ComponentProps } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { stepLabel } from "./agent-map";
import { PAGE_SIZES, listPaging, listQuery } from "./format";
import { traceCsv, traceJson } from "@/lib/trace-csv";
import { EXCLUDE_PREFIX, parseSearch } from "@/lib/trace-search";
import { looksLikeSentence } from "@/lib/plain-words-filter";
import { LoadError } from "./load-error";
import { SearchBox } from "./search-box";
import { MeaningResults } from "./meaning-results";
import { FeedbackCell, failedCheckLabel, failedChecksFor, useFeedback, type FeedbackState } from "./feedback";
import { RANGES, TimeRangePicker } from "./time-range-picker";
import { EnvironmentSwitch } from "../environment-switch";
import { withRememberedEnvironment } from "@/lib/dashboard-environment";
import { traceShortcut } from "./shortcuts";
import { ShortcutHelpDialog } from "./shortcut-help-dialog";
import { ColumnsMenu, DEFAULT_COLUMNS, columnLabel, extraCell, extraIdsFor, isKnownColumn, metaKeysFor, orderColumns, type TraceRowExtras } from "./trace-columns";
import { FirstTraceEmpty } from "../first-trace-empty";
import { TraceCharts, TracesOverTime, type ChartBucket } from "./trace-charts";
import { PathsPanel, pathLabel, usePathsOpen } from "./paths-panel";
import { VersionsPanel, useVersionsOpen } from "./versions-panel";
import { ErrorGroupsPanel, errorGroupLabel, fixQuestion, whyFailingAnswer, type ErrorGroup, type ErrorGroups } from "./error-groups";
import { suggestGroupFix, type GroupFix } from "@/lib/error-group-fix";
import { safeGroupExplanation } from "@/lib/group-explain";
import { FACETS, FacetGroup, decodeValues, encodeValues, type FacetCounts } from "./facet-filter";
import { useActivityPoll } from "@/hooks/use-activity-poll";
import { catchUpOnReturn, livePollDelay } from "@/lib/live-poll-delay";
import { LiveToggle, useTracingLive } from "./live-toggle";
import { TRACE_VIEWS, TracePanel, type TraceView } from "./trace-panel";
import { neighbourRunIds, prefetchSpans } from "./span-prefetch";
import { compactNumber, costOutlier, quickFilterThresholds, downloadFile, emptyTracesState, errorRateHint, errorRateShare, formatCost, formatDuration, fullTimestamp, parseTime, previewText, relativeTime, runRecovered, startingQuery, traceRowLabel, traceTotals } from "./format";
import { StatusCell } from "./status-cell";
import { OLDER_CHECKS_NOT_READ } from "@/lib/run-verdict";
import { EmptyNotice } from "../empty/empty-notice";
import { SampleDataBanner } from "./sample-data-controls";
import { markColdLoad } from "../cold-load-marks";
import { loadErrorMessage, readJson } from "@/lib/safe-json";
import { CachedFetchError, dashboardCache, isAbortError } from "@/lib/client-cache";
import { useAuthIdentity } from "@/components/auth/auth-identity-context";
import { BatchBar } from "./batch-bar";
import { keepListed, togglePage, toggleRun } from "./batch-select";

type TraceRow = TraceRowExtras & {
  runId: string; traceName: string; startedAt: string; durationMs: number; spanCount: number; errorCount: number; recovered?: number | boolean;
  totalCostUsd: number; inputTokens: number; outputTokens: number; modelId: string; endUserId: string;
  sessionId: string; environment: string; release: string; tags: string[]; inputPreview: string; outputPreview: string;
};
type Stats = { traces: number; errors: number; recovered?: number; p50DurationMs: number; p95DurationMs: number; p99DurationMs: number; totalCostUsd: number; inputTokens: number; outputTokens: number; runningTraces: number };
type ListResponse = {
  rows: TraceRow[]; total: number; page: number; pageSize: number;
  /** The topic filter was worked out from the newest traces only. */
  sampled?: boolean;
  histogram: { bucketSeconds: number; buckets: ChartBucket[] }; stats?: Stats; facets?: FacetCounts | null;
  errorGroups?: ErrorGroups | null; range: { from: number; to: number }; error?: string;
};

export type TraceQuery = Record<string, string>;

const COLUMN_STORAGE = "uncoil.tracing.columns";
const ERRORS_STORAGE = "uncoil.tracing.errorGroups";
/** Error group page sizes: the default, then one step per click, up to the server cap of 100. */
const ERROR_GROUP_SIZES = [20, 50, 100];
/** Convex returns at most this many saved explanations per request. */
const MAX_EXPLANATION_SIGNATURES = 50;
/** URL keys that change the view, not the data, so they are not sent to the API. */
const VIEW_KEYS = ["range", "from", "to", "trace", "mode", "view", "columns", "savedView", "step", "ask"];
const EDGE_SEPARATOR = "\u2192";
const HOVER_PREFETCH_MS = 120;
const KEPT_VIEW_MAX_AGE_MS = 10 * 60_000;
// Long enough that the open trace's own request goes first.
const NEIGHBOUR_PREFETCH_MS = 400;

/** Build the shared request parameters for list loads and live refreshes. */
export function traceRequestParams(listInput: TraceQuery, now: number) {
  const params = new URLSearchParams();
  const range = RANGES.find((item) => item.id === listInput.range);
  const to = listInput.to ? Number(listInput.to) : now;
  params.set("to", String(to));
  params.set("from", listInput.from ?? String(to - (range?.ms ?? 86_400_000)));
  for (const [key, value] of Object.entries(listInput)) {
    if (!VIEW_KEYS.includes(key)) params.set(key, value);
  }
  // Hand-edited URLs (?pageSize=abc, ?page=-3) are clamped before they reach the API.
  const paging = listPaging(listInput);
  if (listInput.page) params.set("page", String(paging.page));
  if (listInput.pageSize) params.set("pageSize", String(paging.pageSize));
  return params;
}

/**
 * Cache key for one list view: the request without its moving time window, so coming back to the same
 * filters and relative range finds the last answer even though "now" has moved on.
 */
export function listViewKey(projectId: string, listParams: URLSearchParams, listInput: TraceQuery) {
  const params = new URLSearchParams(listParams);
  if (!listInput.from && !listInput.to) { params.delete("from"); params.delete("to"); params.set("range", listInput.range ?? ""); }
  params.sort();
  return `view:${projectId}:tracing?${params}`;
}

function currentUrlQuery(): TraceQuery {
  if (typeof window === "undefined") return {};
  const query: TraceQuery = {};
  for (const [key, value] of new URLSearchParams(window.location.search)) if (value) query[key] = value.slice(0, key === "q" || key === "sort" ? 200 : 4096);
  return query;
}

// A shared run link (/tracing/<runId>) has no query string; its run id arrives from the server as initialQuery.trace.
function withPathTrace(url: TraceQuery, initial: TraceQuery): TraceQuery {
  if (url.trace || !initial.trace || !/\/tracing\/[^/]+\/?$/.test(window.location.pathname)) return url;
  return { ...url, trace: initial.trace, ...(url.range ? {} : { range: initial.range ?? "90d" }) };
}

function readColumns(): string[] {
  try {
    const stored = JSON.parse(window.localStorage.getItem(COLUMN_STORAGE) ?? "null");
    if (Array.isArray(stored)) return orderColumns(stored.filter((id): id is string => typeof id === "string" && isKnownColumn(id)));
  } catch {}
  return DEFAULT_COLUMNS;
}

/**
 * Signed-in project pages mount only in the browser, after the client-side project gate, so their first render can
 * read this browser's choices and the first list request already carries them. The public demo may be server
 * rendered, so it keeps the defaults until hydration.
 */
function readsChoicesOnFirstRender(projectId: string) {
  return typeof window !== "undefined" && projectId !== DEMO_PROJECT_ID;
}

function readErrorsOpen() {
  try { return window.localStorage.getItem(ERRORS_STORAGE) !== "closed"; } catch { return true; }
}

type PanelProps = ComponentProps<typeof ErrorGroupsPanel>;

/** The error groups list with resolving wired to the project; the public demo project stays read-only. */
function GroupsPanel({ projectId, onResolved, onToggleShowResolved, ...props }: Omit<PanelProps, "onResolve"> & { projectId: string; onResolved: () => void }) {
  if (projectId === DEMO_PROJECT_ID) return <ErrorGroupsPanel {...props} />;
  return <ResolvableGroupsPanel projectId={projectId} onResolved={onResolved} onToggleShowResolved={onToggleShowResolved} {...props} />;
}

function ResolvableGroupsPanel({ projectId, onResolved, ...props }: Omit<PanelProps, "onResolve"> & { projectId: string; onResolved: () => void }) {
  const resolve = useMutation(api.errorGroups.resolve);
  const groups = useMemo(() => props.data?.groups ?? [], [props.data]);
  const unexplained = useMemo(() => groups.filter((group) => !suggestGroupFix(group)).map((group) => group.id).slice(0, MAX_EXPLANATION_SIGNATURES), [groups]);
  const saved = useQuery(api.errorGroups.explanations, unexplained.length ? { projectId: projectId as Id<"projects">, signatures: unexplained } : "skip");
  // Saved rows can predate the safety rules, so each is checked against its group before it is shown.
  const safeSaved = useMemo(() => Object.fromEntries(Object.entries(saved ?? {}).map(([id, fix]) => [id, safeGroupExplanation(fix, groups.find((group) => group.id === id) ?? {})])), [saved, groups]);
  const [written, setWritten] = useState<Record<string, GroupFix | "pending" | { error: string }>>({});
  const explain = useCallback(async (group: ErrorGroup) => {
    if (!group.sampleRunId) return;
    setWritten((all) => ({ ...all, [group.id]: "pending" }));
    const response = await fetch(`/api/projects/${projectId}/error-groups/explain`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ signature: group.id, runId: group.sampleRunId, tool: group.tool, errorType: group.errorType, message: group.message }),
    }).catch(() => null);
    const body = await response?.json().catch(() => null) as (GroupFix & { error?: string }) | null;
    setWritten((all) => ({ ...all, [group.id]: response?.ok && body?.fix ? { cause: body.cause, fix: body.fix } : { error: body?.error ?? "Couldn't explain this error right now." } }));
  }, [projectId]);
  return <ErrorGroupsPanel {...props} aiFixes={{ ...written, ...safeSaved }} onExplain={saved === undefined ? undefined : explain} onResolve={async (group) => {
    await resolve({ projectId: projectId as Id<"projects">, signature: group.id });
    onResolved();
  }} />;
}

export function TracingExplorer({ projectId, initialQuery }: { projectId: string; initialQuery: TraceQuery }) {
  // Next.js syncs our history.replaceState calls into its router and can remount this page with the search
  // params it was first rendered with. The live URL is authoritative in the browser: merging stale server
  // params back in would resurrect removed filters or map mode after Show traces.
  const [query, setQuery] = useState<TraceQuery>(() => ({ range: "90d", ...(typeof window === "undefined" ? initialQuery : withRememberedEnvironment(projectId, withPathTrace(startingQuery(window.location.pathname, currentUrlQuery(), initialQuery), initialQuery))) }));
  const [helpOpen, setHelpOpen] = useState(false);
  const [loaded, setData] = useState<ListResponse | null>(null);
  const [loadedFacets, setFacets] = useState<FacetCounts>({});
  const [loadedView, setLoadedView] = useState<string | null>(null);
  const scope = useAuthIdentity();
  const [settledKey, setSettledKey] = useState<string | null>(null);
  // Bumped after resolving a group so the list reloads even when the time window is fixed.
  const [refreshKey, setRefreshKey] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [searchDraft, setSearchDraft] = useState(query.q ?? "");
  const [wordsBusy, setWordsBusy] = useState(false);
  const [searchError, setSearchError] = useState("");
  // The open search by meaning, with the filters it ran on, so live refreshes do not start (and pay for) a new one.
  const [meaning, setMeaning] = useState<{ text: string; params: string } | null>(null);
  const [columns, setColumns] = useState<string[]>(() => readsChoicesOnFirstRender(projectId) ? columnsFromUrl(currentUrlQuery().columns) ?? readColumns() : DEFAULT_COLUMNS);
  const [filtersOpen, setFiltersOpen] = useState(true);
  const [now, setNow] = useState(() => Date.now());
  const [live, setLive] = useTracingLive();
  const [clock, setClock] = useState(() => Date.now());
  const [fresh, setFresh] = useState<Set<string>>(() => new Set());
  const [starredOnly, setStarredOnly] = useState(false);
  const starredIds = useStarred();
  const [errorsOpen, setErrorsOpen] = useState(() => !readsChoicesOnFirstRender(projectId) || readErrorsOpen());
  // Label of the last clicked error group, for its chip when the group is not in the current list.
  const [pickedGroup, setPickedGroup] = useState<{ id: string; label: string } | null>(null);
  const [pathsOpen, setPathsOpen] = usePathsOpen();
  // Label of the last clicked path, for its chip.
  const [pickedPath, setPickedPath] = useState<{ id: string; label: string } | null>(null);
  const [versionsOpen, setVersionsOpen] = useVersionsOpen();
  // Label of the last clicked prompt version, for its chip.
  const [pickedVersion, setPickedVersion] = useState<{ id: string; label: string } | null>(null);
  const [fix, setFix] = useState<{ runId: string; question: string } | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [why, setWhy] = useState<{ groupId: string; text: string } | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const selected = query.trace ?? null;
  const requestId = useRef(0);
  const activity = useActivityPoll(projectId);
  const { mark: activityMark, changedAt: markChangedAtFn, takeFresh: takeFreshMark } = activity;
  // Resting on a row for a moment starts loading its steps; a pointer sweeping across the list starts nothing.
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const hoverRow = useCallback((runId: string | null) => {
    clearTimeout(hoverTimer.current);
    if (runId && runId !== selected) hoverTimer.current = setTimeout(() => void prefetchSpans(projectId, runId).catch(() => undefined), HOVER_PREFETCH_MS);
  }, [projectId, selected]);
  useEffect(() => () => clearTimeout(hoverTimer.current), []);

  // The server-rendered demo reads the column choice from this browser's storage after hydration.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { if (projectId === DEMO_PROJECT_ID) setColumns(columnsFromUrl(currentUrlQuery().columns) ?? readColumns()); }, [projectId]);
  // Phones start with the filter sidebar collapsed so the traces are visible first.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { if (window.matchMedia("(max-width: 767px)").matches) setFiltersOpen(false); }, []);
  // The error-groups panel's open/closed choice is remembered per browser.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { if (!readErrorsOpen()) setErrorsOpen(false); }, []);
  // Relative start times ("2m ago") stay correct between data refreshes.
  useEffect(() => { const timer = setInterval(() => setClock(Date.now()), 10_000); return () => clearInterval(timer); }, []);

  const update = useCallback((patch: TraceQuery, resetPage = true) => {
    setQuery((current) => {
      const next: TraceQuery = { ...current, ...patch };
      if (resetPage && !("page" in patch)) delete next.page;
      for (const key of Object.keys(next)) if (next[key] === "") delete next[key];
      return next;
    });
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(query);
    window.history.replaceState(null, "", `${window.location.pathname.replace(/\/tracing\/[^/]+\/?$/, "/tracing")}${params.size ? `?${params}` : ""}`);
  }, [query]);

  // Opening a trace only changes panel keys in the URL; keying the list on the rest keeps the list, its filter
  // counts and side panels from reloading (and competing with the trace's own request) on every click.
  const listKey = JSON.stringify(listQuery(query));
  const listInput = useMemo(() => JSON.parse(listKey) as TraceQuery, [listKey]);
  const apiParams = useMemo(() => {
    return traceRequestParams(listInput, now);
  }, [listInput, now]);
  // Error groups start at 20. A click on "Show more groups" asks for the next size with the same filters and window;
  // changing any filter goes back to 20.
  const [groupSize, setGroupSize] = useState({ key: "", size: ERROR_GROUP_SIZES[0] });
  const errorLimit = groupSize.key === listKey ? groupSize.size : ERROR_GROUP_SIZES[0];
  const nextGroupSize = ERROR_GROUP_SIZES.find((size) => size > errorLimit);
  // The activity grid follows the filters but ignores the time range.
  const activityParams = useMemo(() => {
    const params = new URLSearchParams(apiParams);
    params.delete("from");
    params.delete("to");
    return params;
  }, [apiParams]);
  // The metadata keys offered as columns depend on the time range only.
  const rangeParams = useMemo(() => {
    const params = new URLSearchParams();
    params.set("from", apiParams.get("from") ?? "");
    params.set("to", apiParams.get("to") ?? "");
    return params;
  }, [apiParams]);
  const listParams = useMemo(() => {
    const params = new URLSearchParams(apiParams);
    if (errorsOpen && listInput.mode !== "map") {
      params.set("errors", "1");
      if (errorLimit > ERROR_GROUP_SIZES[0]) params.set("errorLimit", String(errorLimit));
    }
    // Optional columns are read only for the traces on the page, and only while their column is on.
    const extras = extraIdsFor(columns), meta = metaKeysFor(columns);
    if (extras.length) params.set("extras", encodeValues(extras));
    if (meta.length) params.set("meta", encodeValues(meta));
    return params;
  }, [apiParams, errorsOpen, errorLimit, listInput.mode, columns]);
  const requestKey = listParams.toString();
  const loading = settledKey !== requestKey;
  // While a view loads, the last answer for the same filters (from this visit or an earlier one) shows at
  // once, dimmed like any pending load, and is replaced as soon as the fresh answer lands.
  const viewKey = listViewKey(projectId, listParams, listInput);
  // The list already on screen wins when it is for this view (a Refresh or a moved window), being newer.
  // A kept list older than KEPT_VIEW_MAX_AGE_MS is too far behind to be worth showing.
  const kept = loading && loadedView !== viewKey ? dashboardCache.peek<ListResponse>(scope, viewKey) : undefined;
  const keptView = kept && kept.ageMs < KEPT_VIEW_MAX_AGE_MS ? kept.value : undefined;
  const data = keptView ?? loaded;
  const facets = keptView ? keptView.facets ?? {} : loadedFacets;
  // Give the list priority over secondary summaries on the first load.
  const deferSummaries = !data && loading;

  useEffect(() => {
    const id = ++requestId.current;
    const controller = new AbortController();
    const params = new URLSearchParams(listParams);
    // Filter counts change with every filter, but not between polls, so only full loads ask for them.
    params.set("facets", "1");
    markColdLoad("list-requested");
    // A filter change or leaving the page cancels the request; an identical one already running is shared.
    dashboardCache
      .load<ListResponse>(scope, `/api/projects/${encodeURIComponent(projectId)}/traces?${params}`, {
        signal: controller.signal,
        keep: false,
        validate: (body) => Array.isArray((body as Partial<ListResponse> | null)?.rows),
      })
      .then((body) => {
        if (id !== requestId.current) return;
        dashboardCache.put(scope, viewKey, body);
        setData(body);
        setLoadedView(viewKey);
        setError(null);
        setSettledKey(requestKey);
        if (body.facets) setFacets(body.facets);
        // A question handed over from the command menu opens the newest trace in Ask AI.
        const { ask, trace } = currentUrlQuery();
        if (ask && !trace && body.rows[0]) {
          setFix({ runId: body.rows[0].runId, question: ask });
          update({ trace: body.rows[0].runId, ask: "" }, false);
        }
      })
      .catch((reason: unknown) => {
        if (isAbortError(reason) || id !== requestId.current) return;
        // A proxy error page or an empty body has no rows; report its status instead of a JSON parse error.
        setError(reason instanceof CachedFetchError ? loadErrorMessage(reason.body as { error?: string }, reason.status, "Tracing") : reason instanceof Error ? reason.message : "Could not load traces");
        setSettledKey(requestKey);
      });
    return () => controller.abort();
  }, [listParams, projectId, requestKey, refreshKey, update, scope, viewKey]);

  // Live updates: for relative ranges, quietly refetch the list with the window moved forward so new traces
  // appear without pressing Refresh. Skipped while paused, for fixed from/to windows, hidden tabs, and while a
  // load is pending. A successful poll clears an earlier error. The cadence follows the project's activity
  // mark: every 5s while data is arriving, once a minute when quiet, and at once when the mark moves.
  useEffect(() => {
    if (!live || query.from || query.to) return;
    const rangeMs = RANGES.find((item) => item.id === query.range)?.ms ?? 86_400_000;
    const hasMark = activityMark !== undefined;
    const markChangedAt = markChangedAtFn();
    let failures = 0;
    let delay = livePollDelay({ hasMark, msSinceMarkChange: Date.now() - markChangedAt, failures });
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    let lastTick = Date.now();
    const tick = async () => {
      lastTick = Date.now();
      if (!document.hidden && settledKey === requestKey) {
        const issued = requestId.current;
        const params = new URLSearchParams(listParams);
        const to = Date.now();
        params.set("to", String(to));
        params.set("from", String(to - rangeMs));
        try {
          const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}/traces?${params}`, { cache: "no-store" });
          const body = response.ok ? ((await response.json()) as ListResponse) : null;
          if (!body) throw new Error(`poll ${response.status}`);
          failures = 0;
          if (issued === requestId.current) {
            setError(null);
            setData((current) => {
              // Only rows that arrive through a live poll are highlighted, never a whole new filter result.
              const known = new Set((current?.rows ?? []).map((row) => row.runId));
              const added = current ? body.rows.map((row) => row.runId).filter((id) => !known.has(id)) : [];
              if (added.length) setFresh(new Set(added));
              return body;
            });
          }
        } catch {
          failures += 1;
        }
      }
      delay = livePollDelay({ hasMark, msSinceMarkChange: Date.now() - markChangedAt, failures });
      if (!stopped) timer = setTimeout(tick, delay);
    };
    // A moved activity mark means new data: refetch now instead of waiting out the interval.
    timer = setTimeout(tick, takeFreshMark() ? 0 : delay);
    // Back in the tab, or back online: refresh now rather than waiting out a long idle interval.
    const stopCatchUp = catchUpOnReturn(() => { if (stopped || Date.now() - lastTick < 2000) return; clearTimeout(timer); timer = setTimeout(tick, 0); });
    return () => { stopped = true; clearTimeout(timer); stopCatchUp(); };
  }, [markChangedAtFn, takeFreshMark, activityMark, listParams, live, projectId, query.from, query.range, query.to, requestKey, settledKey]);

  const rows = useMemo(() => (data?.rows ?? []).filter((row) => !starredOnly || starredIds.includes(row.runId)), [data, starredOnly, starredIds]);
  const totals = useMemo(() => traceTotals(rows), [rows]);
  useEffect(() => { if (rows.length) markColdLoad("first-rows-committed"); }, [rows.length]);
  const feedback = useFeedback(projectId, useMemo(() => rows.map((row) => row.runId), [rows]), projectId !== DEMO_PROJECT_ID && (columns.includes("feedback") || columns.includes("status")));
  const stats = data?.stats;
  // Ticked runs that a filter or page change removed from the list no longer count.
  const ticked = useMemo(() => keepListed(picked, rows.map((row) => row.runId)), [picked, rows]);
  const activeGroup = data?.errorGroups?.groups.find((group) => group.id === query.errorGroup);
  const activeGroupLabel = activeGroup ? errorGroupLabel(activeGroup) : pickedGroup?.id === query.errorGroup ? pickedGroup?.label : query.errorGroup?.slice(0, 8);
  const chartMode = query.mode === "chart";
  const traceView: TraceView = TRACE_VIEWS.some((item) => item.id === query.view) ? (query.view as TraceView) : "tree";

  useEffect(() => {
    if (!fresh.size) return;
    const timer = setTimeout(() => setFresh(new Set()), 2500);
    return () => clearTimeout(timer);
  }, [fresh]);

  const total = data?.total ?? 0;
  const { page, pageSize } = listPaging(query);
  const pageCount = Math.max(1, Math.ceil(total / pageSize));

  const selectedIndex = rows.findIndex((row) => row.runId === selected);
  // Once a trace is open, the ones above and below it start loading so the arrow keys open them at once.
  const neighbourKey = neighbourRunIds(rows.map((row) => row.runId), selected).join("\n");
  useEffect(() => {
    if (!neighbourKey) return;
    const timer = setTimeout(() => { for (const runId of neighbourKey.split("\n")) void prefetchSpans(projectId, runId).catch(() => undefined); }, NEIGHBOUR_PREFETCH_MS);
    return () => clearTimeout(timer);
  }, [neighbourKey, projectId]);
  const selectIndex = useCallback((delta: number) => {
    if (!rows.length) return;
    const index = rows.findIndex((row) => row.runId === selected);
    const next = rows[Math.min(Math.max(index + delta, 0), rows.length - 1)] ?? rows[0];
    update({ trace: next.runId }, false);
  }, [rows, selected, update]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const shortcut = traceShortcut(event);
      if (shortcut === "help") { event.preventDefault(); setHelpOpen(true); return; }
      if (helpOpen) return;
      if (shortcut === "search") { event.preventDefault(); searchRef.current?.focus(); }
      if (shortcut === "close" && selected) update({ trace: "" }, false);
      if (shortcut === "next") { event.preventDefault(); selectIndex(1); }
      if (shortcut === "previous") { event.preventDefault(); selectIndex(-1); }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [helpOpen, selectIndex, selected, update]);

  function toggleColumn(id: string) {
    const next = columns.includes(id) ? columns.filter((column) => column !== id) : orderColumns([...columns, id]);
    setColumns(next);
    update({ columns: JSON.stringify(next) }, false);
    try { window.localStorage.setItem(COLUMN_STORAGE, JSON.stringify(next)); } catch {}
  }

  const applyView = useCallback((next: TraceQuery, chosen: string[]) => { setNow(Date.now()); setQuery(next); setColumns(chosen); setSearchDraft(next.q ?? ""); try { localStorage.setItem(COLUMN_STORAGE, JSON.stringify(chosen)); } catch {} }, []);

  /** Enter in the search box: `field:value` tokens become filters, the remaining words are the text search. */
  function submitSearch(text: string, extra: TraceQuery = {}) {
    const parsed = parseSearch(text);
    if (parsed.errors.length) { setSearchError(parsed.errors[0]!); return; }
    setSearchError("");
    const patch: TraceQuery = { q: parsed.text, ...extra };
    for (const filter of parsed.filters) {
      if (filter.kind === "facet") {
        // A value is either included or excluded: adding it on one side removes it from the other.
        const [add, drop] = filter.negate ? [`${EXCLUDE_PREFIX}${filter.field.key}`, filter.field.key] : [filter.field.key, `${EXCLUDE_PREFIX}${filter.field.key}`];
        const current = decodeValues(patch[add] ?? query[add]);
        if (!current.includes(filter.value)) patch[add] = encodeValues([...current, filter.value]);
        const other = decodeValues(patch[drop] ?? query[drop]).filter((value) => value !== filter.value);
        patch[drop] = encodeValues(other);
      } else if (filter.kind === "status") patch.status = filter.value === "all" ? "" : filter.value;
      else {
        if (filter.bound !== "max") patch[filter.field.key] = String(filter.value);
        if (filter.bound !== "min") patch[filter.field.maxKey!] = String(filter.value);
      }
    }
    setSearchDraft(parsed.text);
    update(patch);
  }

  /** Asks the server to turn a sentence into filters, then applies them like typed filters. */
  async function askPlainWords() {
    const text = searchDraft.trim();
    setWordsBusy(true);
    setSearchError("");
    try {
      const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}/search/plain-words`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text, tzOffsetMinutes: new Date().getTimezoneOffset() }) });
      const data = await response.json().catch(() => ({})) as { error?: string; query?: string; range?: string; from?: number; to?: number };
      if (!response.ok || typeof data.query !== "string") { setSearchError(data.error ?? "Couldn't turn that into filters. Try again in a moment."); return; }
      setNow(Date.now());
      const window: TraceQuery = data.range ? { range: data.range, from: "", to: "" } : data.from !== undefined ? { from: String(data.from), to: String(data.to) } : {};
      submitSearch(data.query, window);
    } catch {
      setSearchError("Couldn't reach the server. Try again in a moment.");
    } finally {
      setWordsBusy(false);
    }
  }

  function toggleErrors() {
    const next = !errorsOpen;
    setErrorsOpen(next);
    try { window.localStorage.setItem(ERRORS_STORAGE, next ? "open" : "closed"); } catch {}
  }

  const [exporting, setExporting] = useState(false);
  async function exportRows(format: "csv" | "json") {
    setExporting(true);
    try {
      // Every trace the filters match, not only the page on screen (up to EXPORT_ROW_CAP).
      let all = rows;
      let notice = "";
      if (total > rows.length && !starredOnly) {
        const loadPage = async (pageNumber: number) => {
          const params = new URLSearchParams(listParams);
          params.set("page", String(pageNumber - 1)); // the list API counts pages from 0
          params.set("pageSize", String(EXPORT_PAGE_SIZE));
          const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}/traces?${params}`, { cache: "no-store" });
          const body = await readJson<ListResponse>(response);
          if (!response.ok || !Array.isArray(body.rows)) throw new Error(loadErrorMessage(body, response.status, "Tracing"));
          return body.rows;
        };
        const collected = await collectExportRows(total, loadPage, undefined, (row) => row.runId);
        all = collected.rows;
        if (collected.incomplete) notice = `Only ${all.length} of ${total} traces could be exported. Try again.`;
        else if (collected.truncated) notice = `The export is limited to the first ${all.length} of ${total} traces. Narrow the filters to export the rest.`;
      }
      const exported = all.map((row) => { const value = feedback.value(row.runId); return { ...row, feedback: value === undefined ? undefined : value ? "up" : "down" }; });
      const stamp = new Date().toISOString().slice(0, 19).replace(/:/g, "-");
      if (format === "csv") downloadFile(`traces-${stamp}.csv`, traceCsv(columns, exported), "text/csv;charset=utf-8");
      else downloadFile(`traces-${stamp}.json`, traceJson(columns, exported), "application/json;charset=utf-8");
      if (notice) setError(notice);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The export failed. Try again.");
    } finally {
      setExporting(false);
    }
  }

  function sortBy(sort: string) {
    const current = query.sort ?? "startedAt";
    update({ sort, dir: current === sort && (query.dir ?? "desc") === "desc" ? "asc" : "desc" });
  }

  const activeFilters = [
    ...FACETS.filter((field) => query[field.key]).map((field) => {
      const values = decodeValues(query[field.key]);
      return { key: field.key, label: `${field.label}: ${values.length > 2 ? `${values.slice(0, 2).join(", ")} +${values.length - 2}` : values.join(", ")}` };
    }),
    ...FACETS.filter((field) => query[`${EXCLUDE_PREFIX}${field.key}`]).map((field) => {
      const values = decodeValues(query[`${EXCLUDE_PREFIX}${field.key}`]);
      return { key: `${EXCLUDE_PREFIX}${field.key}`, label: `${field.label} not: ${values.length > 2 ? `${values.slice(0, 2).join(", ")} +${values.length - 2}` : values.join(", ")}` };
    }),
    ...(query.failedOnly === "1" ? [{ key: "failedOnly", label: "Failed only" }] : []),
    ...(query.status && query.status !== "all" ? [{ key: "status", label: query.status === "error" ? "Errors only" : "Healthy only" }] : []),
    ...(query.minLatencyMs ? [{ key: "minLatencyMs", label: `Latency ≥ ${formatDuration(Number(query.minLatencyMs))}` }] : []),
    ...(query.maxLatencyMs ? [{ key: "maxLatencyMs", label: `Latency ≤ ${formatDuration(Number(query.maxLatencyMs))}` }] : []),
    ...(query.minCostUsd ? [{ key: "minCostUsd", label: `Cost ≥ ${formatCost(Number(query.minCostUsd))}` }] : []),
    ...(query.maxCostUsd ? [{ key: "maxCostUsd", label: `Cost ≤ ${formatCost(Number(query.maxCostUsd))}` }] : []),
    ...(query.minTokens ? [{ key: "minTokens", label: `Tokens ≥ ${compactNumber(Number(query.minTokens))}` }] : []),
    ...(query.maxTokens ? [{ key: "maxTokens", label: `Tokens ≤ ${compactNumber(Number(query.maxTokens))}` }] : []),
    ...(query.errorGroup ? [{ key: "errorGroup", label: `Error: ${activeGroupLabel}` }] : []),
    ...(query.path ? [{ key: "path", label: `Common path: ${pickedPath?.id === query.path ? pickedPath.label : query.path.slice(0, 8)}` }] : []),
    ...(query.version ? [{ key: "version", label: `Prompt version: ${pickedVersion?.id === query.version ? pickedVersion.label : query.version.slice(0, 8)}` }] : []),
    ...(query.node ? [{ key: "node", label: `Step: ${stepLabel(query.node)}` }] : []),
    ...(query.edge ? [{ key: "edge", label: `Path: ${query.edge.split(EDGE_SEPARATOR).map(stepLabel).join(" → ")}` }] : []),
  ];
  const emptyState = emptyTracesState({
    filtered: activeFilters.length > 0 || Boolean(query.q),
    range: query.range ?? "90d",
    rangeLabel: RANGES.find((item) => item.id === (query.range ?? "90d"))?.label,
    custom: Boolean(query.from || query.to),
  });

  const costScale = useMemo(() => {
    const costs = rows.map((row) => Number(row.totalCostUsd) || 0).filter((cost) => cost > 0).sort((a, b) => a - b);
    return { max: costs.length ? costs[costs.length - 1] : 0, median: costs.length ? costs[Math.floor(costs.length / 2)] : 0 };
  }, [rows]);

  const quick = useMemo(() => quickFilterThresholds(stats?.p95DurationMs ?? 0, rows.map((row) => Number(row.totalCostUsd) || 0)), [stats, rows]);
  const costsByAgent = useMemo(() => {
    const map = new Map<string, number[]>();
    for (const row of rows) map.set(row.traceName, [...(map.get(row.traceName) ?? []), Number(row.totalCostUsd) || 0]);
    return map;
  }, [rows]);

  return (
    <div className="flex min-h-svh flex-col bg-[#0B0D10] font-[family-name:var(--font-geist-sans)] text-[13px] text-[#E6E9EE]">
      <ShortcutHelpDialog page="tracing" open={helpOpen} onOpenChange={setHelpOpen} />
      <header className="flex flex-wrap items-center gap-2 border-b border-[#1F242C] px-4 py-2 max-sm:gap-1.5 max-sm:px-2 max-sm:py-1.5">
        <PageTitle>Tracing</PageTitle>
        <form
          className="flex min-w-[220px] flex-1 items-center gap-2 rounded-md border border-[#262C35] bg-[#111418] px-2.5 focus-within:border-[#4A5260]"
          onSubmit={(event) => { event.preventDefault(); submitSearch(searchDraft.trim()); }}
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" className="size-4 text-[#8B93A1]" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
          <label htmlFor="trace-search" className="sr-only">Search traces</label>
          <SearchBox id="trace-search" inputRef={searchRef} value={searchDraft} onChange={(value) => { setSearchDraft(value); setSearchError(""); }}
            onApply={(patch) => update(patch)} onMeaning={projectId === DEMO_PROJECT_ID ? undefined : (text) => setMeaning({ text, params: apiParams.toString() })} facets={facets} query={query} error={searchError}
            placeholder="Search text, errors or stack traces, or filter: model:gpt-5  status:error  latency:>2s" />
          {looksLikeSentence(searchDraft) ? <button type="button" disabled={wordsBusy} onClick={() => void askPlainWords()} title="Turn this sentence into filters. Uses one AI check on Uncoil's model; your own model key is not limited." className="shrink-0 rounded border border-[#4A5260] px-1.5 py-0.5 text-xs text-[#E6E9EE] hover:border-[#F4D44D] disabled:opacity-50">{wordsBusy ? "Working…" : "Words to filters"}</button> : null}
          {query.q ? <button type="button" className="text-xs text-[#8B93A1] hover:text-white" onClick={() => { setSearchDraft(""); update({ q: "" }); }}>Clear</button> : <kbd className="hidden rounded border border-[#262C35] px-1.5 font-mono text-[10px] text-[#6B7380] sm:block" aria-hidden="true">/</kbd>}
        </form>
        <EnvironmentSwitch projectId={projectId} value={decodeValues(query.environment).join(", ")} onChange={(environment) => update({ environment: environment ? encodeValues([environment]) : "" })} />
        <TimeRangePicker range={query.range ?? "90d"} from={query.from ? Number(query.from) : undefined} to={query.to ? Number(query.to) : undefined} now={now}
          onPreset={(id) => { setNow(Date.now()); update({ range: id, from: "", to: "" }); }}
          onCustom={(from, to) => { const current = Date.now(); setNow(current); update({ from: String(from), to: String(Math.min(to, current)) }); }}
          onReset={() => update({ from: "", to: "" })} />
        <LiveToggle live={live} fixedWindow={Boolean(query.from || query.to)} onToggle={() => { if (!live) setNow(Date.now()); setLive(!live); }} />
        <button type="button" onClick={() => setNow(Date.now())} className="h-8 rounded-md border border-[#262C35] px-2.5 text-xs text-[#C9CED6] hover:border-[#4A5260] max-sm:h-10">Refresh</button>
      </header>

      <div className="flex min-h-0 flex-1 flex-wrap">
        {filtersOpen ? (
          <aside aria-label="Filters" className="w-full shrink-0 border-b border-[#1F242C] p-2.5 md:w-56 md:border-b-0 md:border-r">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-sm font-medium">Filters</span>
              <button type="button" className="text-xs text-[#8B93A1] hover:text-white" onClick={() => setFiltersOpen(false)}>Hide</button>
            </div>
            <div role="group" aria-label="Status" className="mb-2 flex rounded-md border border-[#262C35] p-0.5 text-xs">
              {([["all", "All"], ["error", "Errors"], ["healthy", "Healthy"]] as const).map(([value, label]) => {
                const active = (query.status ?? "all") === value;
                return <button key={value} type="button" aria-pressed={active} onClick={() => update({ status: value === "all" ? "" : value })}
                  className={`h-6 flex-1 rounded px-1.5 ${active ? "bg-[#232A34] text-white" : "text-[#8B93A1] hover:text-white"}`}>{label}</button>;
              })}
            </div>
            <button type="button" aria-pressed={starredOnly} onClick={() => setStarredOnly((value) => !value)} title="Show only starred traces among those loaded"
              className={`mb-2 h-7 w-full rounded-md border px-2 text-left text-xs ${starredOnly ? "border-[#F4D44D] text-[#F4D44D]" : "border-[#262C35] text-[#8B93A1] hover:text-white"}`}>
              {starredOnly ? "★" : "☆"} Starred only{starredIds.length ? ` (${starredIds.length})` : ""}
            </button>
            <div className="mb-2 border-t border-[#1A1F27]">
              {FACETS.map((field) => (
                <FacetGroup key={field.key} label={field.label} defaultOpen={field.open} values={decodeValues(query[field.key])} counts={facets[field.key]}
                  onChange={(values) => update({ [field.key]: encodeValues(values) })} />
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <FilterNumber key={`lat-${query.minLatencyMs ?? ""}`} label="Min latency (ms)" value={query.minLatencyMs ?? ""} onChange={(value) => update({ minLatencyMs: value })} />
              <FilterNumber key={`cost-${query.minCostUsd ?? ""}`} label="Min cost (USD)" value={query.minCostUsd ?? ""} step="0.001" onChange={(value) => update({ minCostUsd: value })} />
            </div>
          </aside>
        ) : null}

        <section className="flex min-w-0 flex-[999_1_560px] flex-col">
          <div className="flex flex-wrap items-center gap-1.5 px-4 pt-3 max-sm:gap-2 max-sm:px-2 max-sm:pt-2">
            {projectId === DEMO_PROJECT_ID ? null : <a href={`/dashboard/${encodeURIComponent(projectId)}/steps?${new URLSearchParams(Object.fromEntries(Object.entries(query).filter(([key]) => !["trace", "view", "mode", "page"].includes(key))))}`} className="h-7 border border-[#262C35] px-2.5 py-1 text-xs max-sm:flex max-sm:h-10 max-sm:items-center text-[#C9CED6] hover:text-white" aria-label="Steps, opens with the current filters">Steps</a>}
            <div role="group" aria-label="Show traces as" className="flex max-w-full flex-wrap rounded-md border border-[#262C35] p-0.5 text-xs">
              {([["", "List"], ["chart", "Chart"]] as const).map(([mode, label]) => {
                const active = chartMode === (mode === "chart");
                return <button key={label} type="button" aria-pressed={active} onClick={() => update({ mode }, false)} className={`h-6 rounded px-2.5 max-sm:h-10 max-sm:px-4 ${active ? "bg-[#232A34] text-white" : "text-[#8B93A1] hover:text-white"}`}>{label}</button>;
              })}
            </div>
            <button type="button" onClick={() => { const box = document.getElementById("trace-rows"); box?.scrollIntoView({ block: "start" }); box?.focus({ preventScroll: true }); }} className="h-7 rounded-md border border-[#262C35] px-2.5 text-xs text-[#C9CED6] hover:border-[#4A5260] max-sm:h-10 sm:hidden">Jump to traces</button>
            {!filtersOpen ? <button type="button" onClick={() => setFiltersOpen(true)} className="h-7 rounded-md border border-[#262C35] px-2.5 text-xs text-[#C9CED6] hover:border-[#4A5260] max-sm:h-10">Show filters</button> : null}
            <div role="group" aria-label="Quick filters" className="flex gap-1.5 text-xs max-sm:gap-2">
              {([
                { label: "Failed", active: query.status === "error", patch: { status: "error" }, off: { status: "" }, ready: true },
                { label: "Slow", active: Boolean(query.minLatencyMs), patch: { minLatencyMs: quick.slow ?? "" }, off: { minLatencyMs: "" }, ready: Boolean(quick.slow), hint: "Runs as slow as the slowest 5%" },
                { label: "Costly", active: Boolean(query.minCostUsd), patch: { minCostUsd: quick.costly ?? "" }, off: { minCostUsd: "" }, ready: Boolean(quick.costly), hint: "Runs that cost 3× the typical run or more" },
              ] as { label: string; active: boolean; patch: TraceQuery; off: TraceQuery; ready: boolean; hint?: string }[]).map((chip) => (
                <button key={chip.label} type="button" aria-pressed={chip.active} disabled={!chip.ready && !chip.active} title={chip.hint}
                  onClick={() => update(chip.active ? chip.off : chip.patch)}
                  className={`h-7 max-sm:h-10 rounded-md border px-2.5 disabled:opacity-40 ${chip.active ? "border-[#F4D44D] bg-[#232A34] text-white" : "border-[#262C35] text-[#C9CED6] hover:border-[#4A5260]"}`}>{chip.label}</button>
              ))}
            </div>
            {activeFilters.map((filter) => (
              <button key={filter.key} type="button" onClick={() => update({ [filter.key]: "" })} className="flex h-7 items-center gap-2 max-sm:h-10 rounded-md bg-[#1A1F27] px-2.5 text-xs text-[#E6E9EE] hover:bg-[#232A34]" aria-label={`Remove filter ${filter.label}`}>
                {filter.label}<span aria-hidden="true" className="text-[#8B93A1]">×</span>
              </button>
            ))}
            {activeFilters.length ? <button type="button" className="text-xs text-[#8B93A1] hover:text-white" onClick={() => update(Object.fromEntries(activeFilters.map((f) => [f.key, ""])))}>Clear all</button> : null}
            {/* The right-hand controls belong to the list. In Chart they stay in place, hidden and unfocusable, so the row does not reflow. */}
            <div className={chartMode ? "invisible contents" : "contents"}>
            <button type="button" onClick={() => exportRows("csv")} disabled={!rows.length || loading || exporting} className="ml-auto h-7 max-sm:h-10 rounded-md border border-[#262C35] px-2.5 text-xs text-[#C9CED6] hover:border-[#4A5260] disabled:opacity-40" title="Download the traces that match the filters as CSV (up to 5,000)">Export CSV</button>
            <button type="button" onClick={() => exportRows("json")} disabled={!rows.length || loading || exporting} className="h-7 max-sm:h-10 rounded-md border border-[#262C35] px-2.5 text-xs text-[#C9CED6] hover:border-[#4A5260] disabled:opacity-40" title="Download the traces that match the filters as JSON">Export JSON</button>
            <SavedViews projectId={projectId} target="traces" query={query} columns={columns} onApply={applyView} />
            <ColumnsMenu projectId={projectId} rangeParams={rangeParams} columns={columns} onToggle={toggleColumn}
              onReset={() => { setColumns(DEFAULT_COLUMNS); update({ columns: JSON.stringify(DEFAULT_COLUMNS) }, false); try { window.localStorage.removeItem(COLUMN_STORAGE); } catch {} }} />
            </div>
          </div>

          <StatsStrip stats={stats} loading={!data} onErrors={() => update({ status: "error" })} />

          {chartMode ? null : <TracesOverTime histogram={data?.histogram} range={data?.range} onZoom={(from, to) => update({ from: String(from), to: String(to) })} />}

          {meaning && !chartMode ? (
            <MeaningResults key={`${meaning.text}\n${meaning.params}`} projectId={projectId} query={meaning.text} params={meaning.params}
              onOpen={(runId) => update({ trace: runId }, false)} onClose={() => setMeaning(null)} />
          ) : null}

          {chartMode ? null : (
            <GroupsPanel projectId={projectId} data={data ? data.errorGroups : undefined} open={errorsOpen} loading={loading} active={query.errorGroup} clock={clock}
              showResolved={query.showResolved === "1"} onResolved={() => { dashboardCache.invalidateProject(projectId); setRefreshKey((key) => key + 1); }} onToggleShowResolved={() => update({ showResolved: query.showResolved === "1" ? "" : "1" })}
              onToggle={toggleErrors} onLoadMore={nextGroupSize ? () => setGroupSize({ key: listKey, size: nextGroupSize }) : undefined} loadingMore={loading && errorLimit > ERROR_GROUP_SIZES[0]} onSuggest={(group) => { if (!group.sampleRunId) return; setFix({ runId: group.sampleRunId, question: fixQuestion(group) }); update({ trace: group.sampleRunId }, false); }} why={why && why.groupId === query.errorGroup ? why.text : undefined}
              onWhy={(group) => { // Totals only count every failed run while no group filter is on; a second click keeps the first answer.
                setWhy((current) => current?.groupId === group.id && query.errorGroup === group.id ? current : { groupId: group.id, text: whyFailingAnswer(group, query.errorGroup ? 0 : stats?.errors ?? 0) }); setPickedGroup({ id: group.id, label: errorGroupLabel(group) }); update({ errorGroup: group.id, trace: group.sampleRunId ?? "" }); }}
              onSelect={(group) => { setWhy(null); setPickedGroup({ id: group.id, label: errorGroupLabel(group) }); update({ errorGroup: query.errorGroup === group.id ? "" : group.id }); }} />
          )}

          {!chartMode && projectId !== DEMO_PROJECT_ID && rows.some((row) => row.environment === "sample") ? <SampleDataBanner projectId={projectId} onDone={() => setRefreshKey((key) => key + 1)} /> : null}

          {chartMode ? null : (
            <PathsPanel projectId={projectId} params={apiParams} defer={deferSummaries} open={pathsOpen} active={query.path} onToggle={() => setPathsOpen(!pathsOpen)}
              onSelect={(path) => { setPickedPath({ id: path.id, label: pathLabel(path) }); update({ path: query.path === path.id ? "" : path.id }); }} />
          )}

          {chartMode ? null : (
            <VersionsPanel projectId={projectId} params={apiParams} defer={deferSummaries} open={versionsOpen} active={query.version} clock={clock} onToggle={() => setVersionsOpen(!versionsOpen)}
              onSelect={(agent, version) => { setPickedVersion({ id: version.id, label: `${agent} v${version.number}` }); update({ version: query.version === version.id ? "" : version.id }); }} />
          )}

          <div id="trace-rows" tabIndex={-1} className="min-h-0 flex-1 overflow-auto px-4 outline-none max-sm:px-2">
            {error ? (
              <LoadError message={error} onRetry={() => setNow(Date.now())} />
            ) : chartMode ? (
              <TraceCharts projectId={projectId} filterParams={activityParams} histogram={data?.histogram} range={data?.range} onZoom={(from, to) => update({ from: String(from), to: String(to) })} />
            ) : !loading && rows.length === 0 && emptyState.kind === "setup" && projectId !== DEMO_PROJECT_ID ? (
              <FirstTraceEmpty projectId={projectId} onSampleLoaded={() => setRefreshKey((key) => key + 1)} title="Every run of your agent will land here" description="Each trace shows the steps, the model calls, what it cost and where it failed. Send one and this page fills in within seconds." />
            ) : !loading && rows.length === 0 && emptyState.kind === "range" ? (
              <div className="my-10"><EmptyNotice art="filtered" title={emptyState.title} description="Older traces may still be in this project. Widen the time range to see them."
                action="Show 90 days" onClick={() => { setNow(Date.now()); update({ range: "90d", from: "", to: "" }); }} /></div>
            ) : !loading && rows.length === 0 ? (
              <div className="my-10"><EmptyNotice art="filtered" title="No traces in this range" description={activeFilters.length || query.q ? "Try removing a filter or widening the time range." : "Send traces with the Uncoil SDK and they appear here within seconds."}
                {...(activeFilters.length || query.q
                  ? { action: "Clear filters and show 30 days", onClick: () => { setSearchDraft(""); update({ ...Object.fromEntries(activeFilters.map((f) => [f.key, ""])), q: "", range: "30d" }); } }
                  : { action: projectId === DEMO_PROJECT_ID ? "Back to the overview" : "Open quickstart", href: projectId === DEMO_PROJECT_ID ? `${DEMO_BASE_PATH}` : `/dashboard/${projectId}/quickstart` })} /></div>
            ) : (
              <>
              {feedback.failed ? <p role="alert" className="mt-3 text-xs text-[#FF8A8A]">{feedback.failed}</p> : null}
              {projectId !== DEMO_PROJECT_ID && ticked.length > 0 ? <BatchBar projectId={projectId} runIds={ticked} onClear={() => setPicked([])} /> : null}
              <table className="mt-3 w-full min-w-[900px] border-separate border-spacing-0 text-[13px]">
                <thead className="sticky top-0 z-10 bg-[#0B0D10]">
                  <tr className="text-left text-xs text-[#8B93A1]">
                    {projectId !== DEMO_PROJECT_ID ? <th scope="col" className="w-8 border-b border-[#1F242C] px-2.5 py-1.5"><input type="checkbox" aria-label="Select all runs on this page" checked={rows.length > 0 && rows.every((row) => ticked.includes(row.runId))} onChange={() => setPicked(togglePage(ticked, rows.map((row) => row.runId)))} /></th> : null}
                    {columns.map((id) => {
                      const label = columnLabel(id);
                      const sortKey = id === "feedback" ? "" : id;
                      const active = sortKey && (query.sort ?? "startedAt") === sortKey;
                      return (
                        <th key={id} scope="col" className="border-b border-[#1F242C] px-2.5 py-1.5 font-medium" aria-sort={active ? ((query.dir ?? "desc") === "asc" ? "ascending" : "descending") : undefined}>
                          {sortKey ? <button type="button" onClick={() => sortBy(sortKey)} className={`flex items-center gap-1 hover:text-white max-sm:min-h-10 ${active ? "text-white" : ""}`}>{label}<span aria-hidden="true">{active ? ((query.dir ?? "desc") === "asc" ? "↑" : "↓") : "↕"}</span></button> : label}
                        </th>
                      );
                    })}
                  </tr>
                  <tr className="text-left font-mono text-xs text-[#C9CED6]" data-testid="trace-totals">
                    {columns.map((id, index) => (
                      <td key={id} className="border-b border-[#1F242C] bg-[#10141A] px-2.5 py-1.5">
                        {index === 0 ? <span className="whitespace-nowrap" title={`Totals for the ${totals.count} traces listed on this page, after filters`}>Totals</span>
                          : id === "status" ? `${totals.errors} error${totals.errors === 1 ? "" : "s"}`
                          : id === "cost" ? formatCost(totals.costUsd)
                          : id === "latency" ? `p50 ${formatDuration(totals.p50Ms)}` : null}
                      </td>
                    ))}
                  </tr>
                </thead>
                <tbody className={loading ? "opacity-60" : ""}>
                  {rows.map((row) => (
                    <tr key={row.runId} aria-selected={selected === row.runId} tabIndex={0} aria-label={`${traceRowLabel(row, failedCheckLabel(failedChecksFor(feedback, row.runId)))}${feedback.checksIncomplete?.[row.runId] ? `. ${OLDER_CHECKS_NOT_READ}` : ""}`}
                      className={`cursor-pointer transition-colors duration-700 ${selected === row.runId ? "bg-[#161B22] shadow-[inset_3px_0_0_#F4D44D]" : fresh.has(row.runId) ? "bg-[#1F2A1F]" : Number(row.errorCount) > 0 && !runRecovered(row) ? "bg-[#1A1012] shadow-[inset_3px_0_0_#FF8A8A] hover:bg-[#241518]" : Number(row.errorCount) > 0 ? "shadow-[inset_3px_0_0_#FF8A8A] hover:bg-[#241518]" : "hover:bg-[#12161C]"}`}
                      onClick={() => update({ trace: row.runId }, false)}
                      onPointerEnter={() => hoverRow(row.runId)} onPointerDown={() => void prefetchSpans(projectId, row.runId).catch(() => undefined)} onPointerLeave={() => hoverRow(null)} onFocus={() => hoverRow(row.runId)}
                      onKeyDown={(event) => {
                        // Enter or Space on the row itself opens it; keys on links and buttons inside the row keep their own action.
                        if (event.target !== event.currentTarget || (event.key !== "Enter" && event.key !== " ")) return;
                        event.preventDefault();
                        update({ trace: row.runId }, false);
                      }}>
                      {projectId !== DEMO_PROJECT_ID ? <td className="border-b border-[#171B21] px-2.5 py-1.5 align-middle" onClick={(event) => event.stopPropagation()}><input type="checkbox" aria-label={`Select run ${row.traceName || row.runId}`} checked={ticked.includes(row.runId)} onChange={() => setPicked(toggleRun(ticked, row.runId))} /></td> : null}
                      {columns.map((id) => <td key={id} className="max-w-[320px] truncate border-b border-[#171B21] px-2.5 py-1.5 align-middle">{cell(id, row, update, clock, feedback, projectId, costScale, costsByAgent)}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
              </>
            )}
          </div>

          {chartMode ? null : <footer className="flex flex-wrap items-center justify-between gap-3 border-t max-sm:pr-20 border-[#1F242C] px-4 py-2 text-xs text-[#8B93A1]">
            <span>{loading ? "Loading…" : `${compactNumber(total)} traces`}</span>
            <div className="flex items-center gap-3">
              <label className="flex items-center gap-2">Rows
                <select value={pageSize} onChange={(event) => update({ pageSize: event.target.value })} className="h-7 max-sm:h-11 rounded-md border border-[#262C35] bg-[#111418] px-2 text-[#E6E9EE]">
                  {PAGE_SIZES.map((size) => <option key={size} value={size}>{size}</option>)}
                </select>
              </label>
              <span>Page {page + 1} of {pageCount}</span>
              <button type="button" aria-label="Previous page" disabled={page === 0} onClick={() => update({ page: String(page - 1) }, false)} className="h-7 w-7 rounded-md border border-[#262C35] disabled:opacity-40 max-sm:h-11 max-sm:w-11">‹</button>
              <button type="button" aria-label="Next page" disabled={page + 1 >= pageCount} onClick={() => update({ page: String(page + 1) }, false)} className="h-7 w-7 rounded-md border border-[#262C35] disabled:opacity-40 max-sm:h-11 max-sm:w-11">›</button>
            </div>
          </footer>}
        </section>

        {selected ? (
          <TracePanel
            key={selected} projectId={projectId} runId={selected} askQuestion={fix?.runId === selected ? fix.question : undefined}
            summary={rows.find((row) => row.runId === selected)} initialStepId={query.step}
            view={traceView} onView={(view) => update({ view: view === "tree" ? "" : view }, false)}
            onClose={() => update({ trace: "" }, false)}
            onFilter={(key, value) => update({ [key]: encodeValues([value]), trace: "" })}
            onStep={selectIndex}
            hasPrev={selectedIndex > 0}
            hasNext={selectedIndex < rows.length - 1}
          />
        ) : null}
      </div>
    </div>
  );
}

function cell(id: string, row: TraceRow, update: (patch: TraceQuery, resetPage?: boolean) => void, clock: number, feedback: FeedbackState, projectId: string, costScale: { max: number; median: number }, costsByAgent: Map<string, number[]>) {
  const link = (key: string, value: string) => value
    ? <button type="button" className="max-sm:min-h-10 truncate text-[#8AB4FF] hover:underline" onClick={(event) => { event.stopPropagation(); update({ [key]: encodeValues([value]) }); }}>{value}</button>
    : <span className="text-[#4A5260]">—</span>;
  switch (id) {
    case "startedAt": return <time dateTime={new Date(parseTime(row.startedAt)).toISOString()} title={fullTimestamp(row.startedAt)} className="font-mono text-xs text-[#C9CED6]">{relativeTime(row.startedAt, clock)}</time>;
    case "status": return <StatusCell row={row} failedCheck={failedCheckLabel(failedChecksFor(feedback, row.runId))} passedChecks={feedback.passedChecks[row.runId]} checksLoaded={feedback.checksLoaded} checksIncomplete={Boolean(feedback.checksIncomplete?.[row.runId])} />;
    case "name": return <span className="font-medium">{row.traceName || <span className="font-mono text-xs text-[#8B93A1]">{row.runId.slice(0, 12)}</span>}</span>;
    case "input": return <span className="text-[#C9CED6]">{previewText(row.inputPreview) || <span className="text-[#4A5260]">—</span>}</span>;
    case "output": return <span className="text-[#C9CED6]">{previewText(row.outputPreview) || <span className="text-[#4A5260]">—</span>}</span>;
    case "feedback": return projectId === DEMO_PROJECT_ID ? <span className="text-[#4A5260]">—</span> : <FeedbackCell runId={row.runId} feedback={feedback} />;
    case "latency": return <span className="font-mono text-xs">{formatDuration(row.durationMs)}</span>;
    case "cost": {
      const value = Number(row.totalCostUsd) || 0;
      const high = value > 0 && costScale.median > 0 && value >= costScale.median * 3;
      const outlier = row.traceName ? costOutlier(value, costsByAgent.get(row.traceName) ?? []) : null;
      return (
        <span className="flex min-w-[96px] flex-col gap-1" title={high ? "Costs 3× or more than the typical run on this page" : undefined}>
          <span className={`font-mono text-xs ${high ? "font-bold text-[#F4D44D]" : ""}`}>{formatCost(value)}{high ? " ▲" : ""}</span>
          {outlier ? <span className="w-fit rounded bg-[#3A331A] px-1.5 py-0.5 font-mono text-[10px] text-[#F4D44D]" title={`${outlier.toFixed(1)}x the median cost of ${row.traceName} runs on this page`}>{Math.floor(outlier)}x median</span> : null}
          <span aria-hidden="true" className="block h-[3px] w-full bg-[#1A1F27]"><span className={`block h-full ${high ? "bg-[#F4D44D]" : "bg-[#4A5260]"}`} style={{ width: `${costScale.max > 0 ? Math.max(2, Math.round((value / costScale.max) * 100)) : 0}%` }} /></span>
        </span>
      );
    }
    case "tokens": return <span className="font-mono text-xs text-[#C9CED6]">{compactNumber(Number(row.inputTokens) + Number(row.outputTokens))}</span>;
    case "model": return link("modelId", row.modelId);
    case "user": return link("endUserId", row.endUserId);
    case "session": return link("sessionId", row.sessionId);
    case "tags": return row.tags?.length ? <span className="flex gap-1">{row.tags.slice(0, 3).map((tag) => <button key={tag} type="button" onClick={(event) => { event.stopPropagation(); update({ tag: encodeValues([tag]) }); }} className="rounded bg-[#1A1F27] px-1.5 py-0.5 text-xs hover:bg-[#232A34]">{tag}</button>)}</span> : <span className="text-[#4A5260]">—</span>;
    default: return extraCell(id, row, update, clock);
  }
}

function FilterNumber({ label, value, step = "1", onChange }: { label: string; value: string; step?: string; onChange: (value: string) => void }) {
  const [draft, setDraft] = useState(value);
  const id = `filter-${label.replace(/\W+/g, "-").toLowerCase()}`;
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="mb-0.5 block truncate text-[11px] text-[#8B93A1]" title={label}>{label}</label>
      <input id={id} type="number" min="0" step={step} value={draft} onChange={(event) => setDraft(event.target.value)}
        onBlur={() => draft !== value && onChange(draft)} onKeyDown={(event) => { if (event.key === "Enter") onChange(draft); }}
        className="h-7 w-full rounded border border-[#262C35] bg-[#111418] px-2 text-xs text-[#E6E9EE] outline-none focus:border-[#4A5260]" placeholder="Any" />
    </div>
  );
}

function StatsStrip({ stats, loading, onErrors }: { stats?: Stats; loading: boolean; onErrors: () => void }) {
  const errorRate = stats ? errorRateShare(stats) : 0;
  const tiles: Array<{ label: string; value: string; hint?: string; tone?: string; onClick?: () => void }> = [
    { label: "Traces", value: stats ? compactNumber(stats.traces) : "—" },
    { label: "Error rate", value: stats ? `${(errorRate * 100).toFixed(errorRate && errorRate < 0.1 ? 1 : 0)}%` : "—", hint: stats ? errorRateHint(stats) : undefined, tone: errorRate > 0 ? "text-[#FF8A8A]" : undefined, onClick: stats?.errors || stats?.recovered ? onErrors : undefined },
    { label: "Latency p50", value: stats && stats.traces > stats.runningTraces ? formatDuration(stats.p50DurationMs) : "—", hint: stats?.runningTraces ? `${compactNumber(stats.runningTraces)} running` : undefined },
    { label: "Latency p95", value: stats && stats.traces > stats.runningTraces ? formatDuration(stats.p95DurationMs) : "—", hint: stats?.runningTraces ? `${compactNumber(stats.runningTraces)} running` : undefined },
    { label: "Latency p99", value: stats && stats.traces > stats.runningTraces ? formatDuration(stats.p99DurationMs) : "—", hint: stats?.runningTraces ? `${compactNumber(stats.runningTraces)} running` : undefined },
    { label: "Total cost", value: stats ? formatCost(stats.totalCostUsd) : "—", hint: stats?.traces ? `${formatCost(stats.totalCostUsd / stats.traces)} per trace` : undefined },
    { label: "Tokens", value: stats ? compactNumber(stats.inputTokens + stats.outputTokens) : "—", hint: stats ? `${compactNumber(stats.inputTokens)} in · ${compactNumber(stats.outputTokens)} out` : undefined },
  ];
  return (
    <section aria-label="Summary for this range" aria-busy={loading} className="mx-4 mt-3 grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-[#1F242C] bg-[#1F242C] sm:grid-cols-3 xl:grid-cols-7">
      {tiles.map((tile) => {
        const body = (
          <>
            <span className="block text-xs text-[#8B93A1]">{tile.label}</span>
            <span className={`mt-0.5 block font-mono text-[15px] leading-5 ${tile.tone ?? "text-[#E6E9EE]"}`}>{tile.value}</span>
            {tile.hint ? <span className="mt-0.5 block truncate font-mono text-[11px] text-[#6B7380]">{tile.hint}</span> : null}
          </>
        );
        return tile.onClick ? (
          <button key={tile.label} type="button" onClick={tile.onClick} title="Show only traces with errors, including recovered ones" className="min-w-0 bg-[#0E1115] px-3 py-2 text-left hover:bg-[#12161C]">{body}</button>
        ) : (
          <div key={tile.label} className="min-w-0 bg-[#0E1115] px-3 py-2">{body}</div>
        );
      })}
    </section>
  );
}
