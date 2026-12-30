"use client";
import { UnpricedNote } from "../costs/unpriced-note";
import { EXPORT_PAGE_SIZE, collectExportRows } from "./export-pages";
import { PageTitle } from "@/components/dashboard/page-title";
import { useStarred } from "./starred";
import { SavedViews } from "./saved-views";
import { DEMO_BASE_PATH, DEMO_PROJECT_ID } from "@/lib/demo/demo-config";
import { columnsFromUrl } from "@/lib/saved-view-state";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentProps } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { stepLabel } from "./agent-map";
import { PAGE_SIZES, listPaging, listQuery } from "./format";
import { traceCsv, traceJson } from "@/lib/trace-csv";
import { EXCLUDE_PREFIX, parseSearch } from "@/lib/trace-search";
import { useAiAnswers } from "@/hooks/use-hosted-ai";
import { looksLikeSentence } from "@/lib/plain-words-filter";
import { LoadError } from "./load-error";
import { SearchBox } from "./search-box";
import { MeaningResults } from "./meaning-results";
import { FeedbackCell, failedCheckLabel, failedChecksFor, useFeedback, type FeedbackState } from "./feedback";
import { RANGES, TimeRangePicker } from "./time-range-picker";
import { EnvironmentSwitch } from "../environment-switch";
import { addressQuery, withRememberedEnvironment, withoutAllEnvironments } from "@/lib/dashboard-environment";
import { clearTimeWindow, withRememberedTimeRange, writeTimeRange } from "@/lib/dashboard-time-range";
import { traceShortcut } from "./shortcuts";
import { ShortcutHelpDialog } from "./shortcut-help-dialog";
import { ColumnsMenu, DEFAULT_COLUMNS, columnLabel, extraCell, extraIdsFor, isKnownColumn, metaKeysFor, orderColumns, type TraceRowExtras } from "./trace-columns";
import { FirstTraceEmpty } from "../first-trace-empty";
import { TraceCharts, TracesOverTime, type ChartBucket } from "./trace-charts";
import { PathsPanel, pathLabel, panelOpenFromStorage, usePathsOpen } from "./paths-panel";
import { VersionsPanel, useVersionsOpen } from "./versions-panel";
import { ErrorGroupsPanel, errorGroupLabel, fixQuestion, whyFailingAnswer, type ErrorGroup, type ErrorGroups } from "./error-groups";
import { suggestGroupFix, type GroupFix } from "@/lib/error-group-fix";
import { safeGroupExplanation } from "@/lib/group-explain";
import { FACETS, FacetGroup, decodeValues, encodeValues, type FacetCounts } from "./facet-filter";
import { useActivityPoll } from "@/hooks/use-activity-poll";
import { catchUpOnReturn, livePollDelay } from "@/lib/live-poll-delay";
import { LiveToggle, useTracingLive } from "./live-toggle";
import { TraceMoreMenu } from "./trace-more-menu";
import { TRACE_VIEWS, TracePanel, type TraceView } from "./trace-panel";
import { neighbourRunIds, prefetchSpans } from "./span-prefetch";
import { MEANING_SEARCH_ON } from "@/lib/hosted-ai";
import { NO_TOKENS, NO_TOKENS_NOTE, runSentNoTokens, compactNumber, costNote, costOutlier, costText, quickFilterThresholds, downloadFile, emptyTracesState, errorRateHint, errorRateShare, formatCost, formatDuration, fullTimestamp, parseTime, previewText, relativeTime, runEndedFailed, startingQuery, traceRowLabel, traceTotals } from "./format";
import { STATUS_LABELS, StatusCell } from "./status-cell";
import { PHONE_BOX_CLASS, PHONE_IDS, PhoneListBar, phoneCellClass, phoneRowClass } from "./phone-trace-row";
import { OLDER_CHECKS_NOT_READ } from "@/lib/run-verdict";
import { EmptyNotice } from "../empty/empty-notice";
import { SampleDataBanner } from "./sample-data-controls";
import { SAMPLE_ENVIRONMENT, SAMPLE_TAG } from "@/lib/demo/sample-markers";
import { markColdLoad } from "../cold-load-marks";
import { loadErrorMessage, readJson } from "@/lib/safe-json";
import { CachedFetchError, dashboardCache, isAbortError } from "@/lib/client-cache";
import { useAuthIdentity } from "@/components/auth/auth-identity-context";
import { BatchBar } from "./batch-bar";
import { keepListed, togglePage, toggleRun } from "./batch-select";
import { closeTraceHistory, locationKey, queryFromSearch, saveListScroll, syncTraceUrl, takeListScroll, usePushIntent } from "./trace-history";
import { returnFocusToRow } from "./focus-return";
import { SkipToTraces, focusFirstTrace } from "./skip-to-traces";
import { earlyTracesNow, takeEarlyTraces, writeLastList } from "./early-traces";

type TraceRow = TraceRowExtras & {
  runId: string; traceName: string; startedAt: string; durationMs: number; spanCount: number; errorCount: number; recovered?: number | boolean; running?: number | boolean; unfinished?: number | boolean;
  totalCostUsd: number; unknownCostSteps?: number; inputTokens: number; outputTokens: number; modelId: string; endUserId: string;
  sessionId: string; environment: string; release: string; tags: string[]; inputPreview: string; outputPreview: string;
};
type Stats = { traces: number; errors: number; recovered?: number; p50DurationMs: number; p95DurationMs: number; p99DurationMs: number; totalCostUsd: number; unknownCostSteps?: number; inputTokens: number; outputTokens: number; runningTraces: number };
type ListResponse = {
  rows: TraceRow[]; total: number; page: number; pageSize: number;
  /** The topic filter was worked out from the newest traces only. */
  sampled?: boolean;
  histogram: { bucketSeconds: number; buckets: ChartBucket[] }; stats?: Stats; facets?: FacetCounts | null;
  errorGroups?: ErrorGroups | null; range: { from: number; to: number }; error?: string;
};

export type TraceQuery = Record<string, string>;

/** The table region keeps its height while the rows load (twelve rows on computers, about seven on phones), so the footer and the panels above do not move. */
const TABLE_REGION = "min-h-[390px] max-sm:min-h-[490px]";
const SKELETON_ROWS = 12;
/** One line per run on computers. Touch screens keep the taller rows, which are easier to hit. */
const ROW_CELL = "sm:py-[3px] sm:pointer-coarse:py-1.5";
/** The three summary panels share one row while closed; an open panel moves below the row at full width. */
const PANEL_ROW = [
  "mx-4 mt-2 flex flex-wrap items-start gap-1.5 [&>section]:min-w-0 [&>section]:flex-1",
  "[&>section:has(>h2>button[aria-expanded=true])]:order-2 [&>section:has(>h2>button[aria-expanded=true])]:basis-full",
  "max-sm:mx-2 max-sm:grid max-sm:grid-cols-3 max-sm:items-stretch max-sm:[&>section]:order-1",
  "max-sm:[&>section:has(>h2>button[aria-expanded=true])]:order-2 max-sm:[&>section:has(>h2>button[aria-expanded=true])]:col-span-3",
  "max-sm:[&_h2>button]:min-h-10 max-sm:[&_h2>button]:gap-1 max-sm:[&_h2>button]:px-2 max-sm:[&_h2>button]:py-0 max-sm:[&_h2>button]:text-[11px]",
  "max-sm:[&_h2>button>span.font-medium]:min-w-0 max-sm:[&_h2>button>span.font-medium]:leading-tight",
  "max-sm:[&_h2>button[aria-expanded=false]>span.font-mono]:hidden",
].join(" ");
const COLUMN_STORAGE = "uncoil.tracing.columns";
const ERRORS_STORAGE = "uncoil.tracing.errorGroups";
/** Error group page sizes: the default, then one step per click, up to the server cap of 100. */
const ERROR_GROUP_SIZES = [20, 50, 100];
/** Convex returns at most this many saved explanations per request. */
const MAX_EXPLANATION_SIGNATURES = 50;
/** URL keys that change the view, not the data, so they are not sent to the API. */
const VIEW_KEYS = ["range", "from", "to", "trace", "mode", "view", "columns", "savedView", "step", "ask", "panel"];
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

const FACETS_MAX_AGE_MS = 30_000;
const EMPTY_FACETS: FacetCounts = {};

/** The facet-count request: the list's filters and window without paging or sorting, asking for counts only. */
export function facetsRequestParams(apiParams: URLSearchParams) {
  const params = new URLSearchParams(apiParams);
  for (const key of ["page", "pageSize", "sort", "dir", "facets", "errors", "errorLimit", "extras", "meta"]) params.delete(key);
  params.set("facets", "only");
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

/**
 * Identity of one set of filter counts: sign-in scope, project and the effective filters, with a relative range
 * kept by name so the moving window does not make identical counts look different. Counts are shown only when
 * this matches the current query exactly.
 */
export function facetsIdentityKey(scope: string | null, projectId: string, facetParams: URLSearchParams, input: TraceQuery) {
  const params = new URLSearchParams(facetParams);
  if (!input.from && !input.to) { params.delete("from"); params.delete("to"); params.set("range", input.range ?? ""); }
  params.sort();
  return `${scope}|${projectId}|${params}`;
}

export function facetsFor(loaded: { identity: string; counts: FacetCounts } | null, identity: string): FacetCounts {
  return loaded && loaded.identity === identity ? loaded.counts : EMPTY_FACETS;
}

function currentUrlQuery(): TraceQuery {
  if (typeof window === "undefined") return {};
  return queryFromSearch(window.location.search);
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

/** The error groups panel starts collapsed; only a stored "open" choice opens it (and requests the groups). */
function readErrorsOpen() {
  try { return panelOpenFromStorage(window.localStorage.getItem(ERRORS_STORAGE)); } catch { return false; }
}

const PANEL_ACTION_CLASS = "h-10 min-w-0 flex-1 truncate rounded-md border border-[#262C35] px-2.5 text-xs text-[#C9CED6] hover:border-[#4A5260] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4D44D] sm:h-7 sm:flex-none";

/**
 * Shown while at least one summary panel is open. On phones it is a full-width row of the panel grid, between the
 * panel buttons and the open panel; from sm up it sits under the panels. Collapse all closes each open panel the
 * way its own button does, so the remembered choice changes no more than a normal close.
 */
export function PanelActions({ onCollapseAll, onJump = () => { focusFirstTrace(); } }: { onCollapseAll: () => void; onJump?: () => void }) {
  return (
    <div data-testid="trace-panel-actions" className="flex items-center gap-1.5 max-sm:order-1 max-sm:col-span-3 sm:mx-4 sm:mt-3">
      <button type="button" onClick={onCollapseAll} className={PANEL_ACTION_CLASS}>Collapse all panels</button>
      <button type="button" onClick={onJump} className={PANEL_ACTION_CLASS}>Jump to traces</button>
    </div>
  );
}

/** Only runs that ended failed. The status filter is cleared, because "healthy" with it would match nothing. */
const FAILED_RUNS: TraceQuery = { failedOnly: "1", status: "" };
/** What the error rate opens: the failed runs it counts, or, when every run recovered, the runs with errors. */
export function errorRateFilter(stats?: Pick<Stats, "errors">): TraceQuery {
  return stats?.errors ? FAILED_RUNS : { failedOnly: "", status: "error" };
}

/** The filters after a change. Picking a status ends "Failed", because failed runs that are healthy do not exist and an error status adds nothing to it. */
export function patchFilters(current: TraceQuery, patch: TraceQuery): TraceQuery {
  const next: TraceQuery = { ...current, ...(patch.status ? { failedOnly: "" } : {}), ...patch };
  for (const key of Object.keys(next)) if (next[key] === "") delete next[key];
  return next;
}

/** "Showing failed and slow traces" for the quick filters that are on, or an empty string when none is. */
export function quickSummary(labels: string[]): string {
  if (!labels.length) return "";
  const words = labels.map((label) => label.toLowerCase());
  return `Showing ${words.length > 1 ? `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}` : words[0]} traces`;
}

type PanelProps = ComponentProps<typeof ErrorGroupsPanel>;

/** The error groups list with resolving wired to the project; the public demo project stays read-only. */
function GroupsPanel({ projectId, onResolved, onToggleShowResolved, ...props }: Omit<PanelProps, "onResolve"> & { projectId: string; onResolved: () => void }) {
  if (projectId === DEMO_PROJECT_ID) return <ErrorGroupsPanel {...props} />;
  return <ResolvableGroupsPanel projectId={projectId} onResolved={onResolved} onToggleShowResolved={onToggleShowResolved} {...props} />;
}

function ResolvableGroupsPanel({ projectId, onResolved, ...props }: Omit<PanelProps, "onResolve"> & { projectId: string; onResolved: () => void }) {
  const resolve = useMutation(api.errorGroups.resolve);
  const aiAnswers = useAiAnswers(projectId);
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
  return <ErrorGroupsPanel {...props} aiFixes={{ ...written, ...safeSaved }} onExplain={saved === undefined || !aiAnswers ? undefined : explain} onResolve={async (group) => {
    await resolve({ projectId: projectId as Id<"projects">, signature: group.id });
    onResolved();
  }} />;
}

export function TracingExplorer({ projectId, initialQuery }: { projectId: string; initialQuery: TraceQuery }) {
  // Next.js syncs our history.replaceState calls into its router and can remount this page with the search
  // params it was first rendered with. The live URL is authoritative in the browser: merging stale server
  // params back in would resurrect removed filters or map mode after Show traces.
  const [query, setQuery] = useState<TraceQuery>(() => {
    if (typeof window === "undefined") return { range: "90d", ...initialQuery };
    const opened = withPathTrace(startingQuery(window.location.pathname, currentUrlQuery(), initialQuery), initialQuery);
    return { range: "90d", ...withRememberedEnvironment(projectId, withRememberedTimeRange(projectId, opened)) };
  });
  const [helpOpen, setHelpOpen] = useState(false);
  const aiAnswers = useAiAnswers(projectId);
  const [loaded, setData] = useState<ListResponse | null>(null);
  const [loadedFacets, setFacets] = useState<{ identity: string; counts: FacetCounts } | null>(null);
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
  // Phones start with the sidebar closed from the first render, so it does not open and then collapse (a layout shift).
  const [filtersOpen, setFiltersOpen] = useState(() => !(readsChoicesOnFirstRender(projectId) && typeof window.matchMedia === "function" && window.matchMedia("(max-width: 767px)").matches));
  // The first window matches the one the page's early list request used, so that request can be taken over.
  const [now, setNow] = useState(() => (typeof window === "undefined" ? null : earlyTracesNow(window, projectId)) ?? Date.now());
  const [live, setLive] = useTracingLive();
  // True while the project has no runs at all. The page then waits for the first one, also when Live is paused.
  const [waiting, setWaiting] = useState(false);
  const [clock, setClock] = useState(() => Date.now());
  const [fresh, setFresh] = useState<Set<string>>(() => new Set());
  const [starredOnly, setStarredOnly] = useState(false);
  const starredIds = useStarred();
  const [errorsOpen, setErrorsOpen] = useState(() => readsChoicesOnFirstRender(projectId) && (query.panel === "errors" || readErrorsOpen()));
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
  // The page's early list request, taken once at the first list load and kept for a re-run of the same request.
  const earlyTried = useRef(false);
  const early = useRef<{ key: string; body: Promise<unknown> } | null>(null);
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
  useEffect(() => { if (currentUrlQuery().panel === "errors" || readErrorsOpen()) setErrorsOpen(true); }, []);
  // Relative start times ("2m ago") stay correct between data refreshes.
  useEffect(() => { const timer = setInterval(() => setClock(Date.now()), 10_000); return () => clearInterval(timer); }, []);

  // History: opening a trace from the list pushes one entry so Back returns to the list. Prev/next inside the panel,
  // typing, filters, live refresh and the first sync of a deep link only replace the current entry.
  const pushIntent = usePushIntent();
  const syncedQuery = useRef<TraceQuery | null>(null);
  const pendingScroll = useRef<number | null>(null);
  const [restoreTick, setRestoreTick] = useState(0);
  const update = useCallback((patch: TraceQuery, resetPage = true, how: "push" | "replace" = "push") => {
    if (patch.trace && how === "push") pushIntent.mark();
    setQuery((current) => {
      const next = patchFilters(current, patch);
      if (resetPage && !("page" in patch)) delete next.page;
      return next;
    });
  }, [pushIntent]);

  useEffect(() => {
    const previous = syncedQuery.current;
    syncedQuery.current = query;
    const intent = pushIntent.take();
    // The list scroll position is saved under the list URL before the trace entry replaces it in the address bar.
    if (intent && previous && !previous.trace && query.trace) {
      try { saveListScroll(window.sessionStorage, locationKey(window), document.getElementById("trace-rows")?.scrollTop ?? 0); } catch {}
    }
    syncTraceUrl(window, addressQuery(projectId, query), previous && addressQuery(projectId, previous), intent);
  }, [query, pushIntent, projectId]);

  // Back and Forward: the address bar is authoritative. Rebuild the state from it without writing history again.
  useEffect(() => {
    function onPopState() {
      const next: TraceQuery = { range: "90d", ...withoutAllEnvironments(currentUrlQuery()) };
      pushIntent.clear();
      if (!next.trace) { try { pendingScroll.current = takeListScroll(window.sessionStorage, locationKey(window)); } catch { pendingScroll.current = null; } }
      setQuery(next);
      setSearchDraft(next.q ?? "");
      setRestoreTick((tick) => tick + 1);
      const chosen = columnsFromUrl(next.columns);
      if (chosen) setColumns(chosen);
    }
    // A remount (Next.js renders the page again on Back) starts from the live URL; its list scroll is restored too.
    if (!currentUrlQuery().trace) {
      try { pendingScroll.current ??= takeListScroll(window.sessionStorage, locationKey(window)); } catch {}
    }
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [pushIntent]);

  // Closing from the X or Escape steps back when Open created the entry; a deep link just drops the trace key.
  const closeTrace = useCallback(() => {
    if (closeTraceHistory(window) === "replace") update({ trace: "" }, false, "replace");
  }, [update]);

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
  // Give the list priority over secondary summaries on the first load.
  const deferSummaries = !data && loading;

  // Filter counts are only shown in the filters panel and in search suggestions, so they load in their own
  // request (facets=only) when one of those is in use, and never hold back the rows. They depend on the
  // filters and window only, not on the page, sort or live polls.
  const facetParams = useMemo(() => facetsRequestParams(apiParams), [apiParams]);
  const facetsKey = facetParams.toString();
  // Counts are shown only for the exact project, sign-in and query they were loaded for. While a replacement
  // is pending or after it failed, the panel shows no counts instead of the previous query's numbers.
  const facetsIdentity = facetsIdentityKey(scope, projectId, facetParams, listInput);
  const facets: FacetCounts = facetsFor(loadedFacets, facetsIdentity);
  const [searchActive, setSearchActive] = useState(false);
  const facetRequestId = useRef(0);
  useEffect(() => {
    if (searchActive) return;
    const onFocus = (event: FocusEvent) => { if (event.target === searchRef.current) setSearchActive(true); };
    document.addEventListener("focusin", onFocus);
    return () => document.removeEventListener("focusin", onFocus);
  }, [searchActive]);
  const facetsWanted = filtersOpen || searchActive;
  useEffect(() => {
    if (!facetsWanted || loading) return; // rows first: the counts are asked for only once the list has answered
    const id = ++facetRequestId.current;
    const controller = new AbortController();
    dashboardCache
      .load<{ facets?: FacetCounts | null }>(scope, `/api/projects/${encodeURIComponent(projectId)}/traces?${facetsKey}`, {
        signal: controller.signal,
        maxAgeMs: FACETS_MAX_AGE_MS,
        validate: (body) => typeof (body as { facets?: unknown } | null)?.facets === "object",
      })
      .then((body) => { if (id === facetRequestId.current && body.facets) setFacets({ identity: facetsIdentity, counts: body.facets }); })
      .catch(() => undefined);
    return () => controller.abort();
  }, [facetsWanted, loading, facetsKey, facetsIdentity, projectId, scope, refreshKey]);

  useEffect(() => {
    const id = ++requestId.current;
    const controller = new AbortController();
    const params = new URLSearchParams(listParams);
    markColdLoad("list-requested");
    const validate = (body: unknown) => Array.isArray((body as Partial<ListResponse> | null)?.rows);
    // A filter change or leaving the page cancels the request; an identical one already running is shared.
    const load = () => dashboardCache.load<ListResponse>(scope, `/api/projects/${encodeURIComponent(projectId)}/traces?${params}`, {
      signal: controller.signal,
      keep: false,
      validate,
    });
    // The first load takes over the page's early request when it is exactly this one; if that request
    // failed, the list is fetched as usual.
    if (!earlyTried.current) {
      earlyTried.current = true;
      const taken = takeEarlyTraces(window, projectId, requestKey);
      if (taken) early.current = { key: requestKey, body: taken };
    }
    if (early.current?.key !== requestKey) early.current = null;
    const pending = early.current
      ? early.current.body.then((body) => { if (!validate(body)) throw new Error("Early traces answer has no rows"); return body as ListResponse; }).catch(load)
      : load();
    pending
      .then((body) => {
        if (id !== requestId.current) return;
        early.current = null;
        dashboardCache.put(scope, viewKey, body);
        setData(body);
        setLoadedView(viewKey);
        setError(null);
        setSettledKey(requestKey);
        // The next page load can start this request early (window length only, never the answer).
        if (projectId !== DEMO_PROJECT_ID) { try { writeLastList(window.localStorage, projectId, params, listInput); } catch {} }
        // A question handed over from the command menu opens the newest trace in Ask AI.
        const { ask, trace } = currentUrlQuery();
        if (ask && !trace && body.rows[0]) {
          setFix({ runId: body.rows[0].runId, question: ask });
          update({ trace: body.rows[0].runId, ask: "" }, false, "replace");
        }
      })
      .catch((reason: unknown) => {
        if (isAbortError(reason) || id !== requestId.current) return;
        early.current = null;
        // A proxy error page or an empty body has no rows; report its status instead of a JSON parse error.
        setError(reason instanceof CachedFetchError ? loadErrorMessage(reason.body as { error?: string }, reason.status, "Tracing") : reason instanceof Error ? reason.message : "Could not load traces");
        setSettledKey(requestKey);
      });
    return () => controller.abort();
  }, [listParams, listInput, projectId, requestKey, refreshKey, update, scope, viewKey]);

  // Live updates: for relative ranges, quietly refetch the list with the window moved forward so new traces
  // appear without pressing Refresh. Skipped while paused, for fixed from/to windows, hidden tabs, and while a
  // load is pending. A successful poll clears an earlier error. The cadence follows the project's activity
  // mark: every 5s while data is arriving, once a minute when quiet, and at once when the mark moves.
  useEffect(() => {
    if (!(live || waiting) || query.from || query.to) return;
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
  }, [markChangedAtFn, takeFreshMark, activityMark, listParams, live, waiting, projectId, query.from, query.range, query.to, requestKey, settledKey]);

  const rows = useMemo(() => (data?.rows ?? []).filter((row) => !starredOnly || starredIds.includes(row.runId)), [data, starredOnly, starredIds]);
  const totals = useMemo(() => traceTotals(rows), [rows]);
  const totalErrors = [totals.errors || !totals.failedSteps ? STATUS_LABELS.errors(totals.errors) : "", totals.failedSteps ? STATUS_LABELS.failedSteps(totals.failedSteps) : ""].filter(Boolean).join(", ");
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
      if (shortcut === "close" && selected) closeTrace();
      if (shortcut === "next") { event.preventDefault(); selectIndex(1); }
      if (shortcut === "previous") { event.preventDefault(); selectIndex(-1); }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [closeTrace, helpOpen, selectIndex, selected]);

  // After a trace closes, focus goes back to its row (unless focus already moved); a restored scroll position is applied once rows render.
  const lastSelected = useRef<string | null>(null);
  useEffect(() => {
    const was = lastSelected.current;
    lastSelected.current = selected;
    if (was && !selected) returnFocusToRow(document, was);
  }, [selected]);
  useEffect(() => {
    if (pendingScroll.current === null || !rows.length || loading) return;
    const box = document.getElementById("trace-rows");
    if (box) box.scrollTop = pendingScroll.current;
    pendingScroll.current = null;
  }, [rows.length, loading, restoreTick]);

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
      } else if (filter.kind === "status") Object.assign(patch, filter.value === "all" ? { status: "", failedOnly: "" } : { status: filter.value });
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

  /** A custom range or a chart zoom: a fixed window, never past now. */
  function pickWindow(from: number, to: number) {
    const current = Date.now();
    const picked = { from: String(from), to: String(Math.min(to, current)) };
    setNow(current);
    writeTimeRange(projectId, picked);
    update(picked);
  }

  function toggleErrors() {
    const next = !errorsOpen;
    setErrorsOpen(next);
    if (query.panel) update({ panel: "" }, false, "replace");
    try { window.localStorage.setItem(ERRORS_STORAGE, next ? "open" : "closed"); } catch {}
  }

  /** Closes every open panel through the same handlers as the panel buttons, so each saves its own normal closed choice. */
  function collapseAllPanels() {
    if (errorsOpen) toggleErrors();
    if (pathsOpen) setPathsOpen(false);
    if (versionsOpen) setVersionsOpen(false);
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
    filtered: activeFilters.length > 0 || Boolean(query.q) || starredOnly,
    range: query.range ?? "90d",
    rangeLabel: RANGES.find((item) => item.id === (query.range ?? "90d"))?.label,
    custom: Boolean(query.from || query.to),
  });
  // A view kept from an earlier visit counts as an answer, so coming back to an empty project does not flash the filters.
  const noRunsYet = projectId !== DEMO_PROJECT_ID && emptyState.kind === "setup" && !error && !selected && data?.total === 0 && (!loading || keptView !== undefined);
  if (waiting !== noRunsYet) setWaiting(noRunsYet);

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

  const stepsHref = `/dashboard/${encodeURIComponent(projectId)}/steps?${new URLSearchParams(Object.fromEntries(Object.entries(query).filter(([key]) => !["trace", "view", "mode", "page"].includes(key))))}`;
  const quickChips = [
    { label: "Failed", active: query.failedOnly === "1", patch: FAILED_RUNS, off: { failedOnly: "" }, ready: true, hint: "Runs that ended failed. Runs that recovered or are still running are not included, and neither is a completed run with a failed check" },
    { label: "Slow", active: Boolean(query.minLatencyMs), patch: { minLatencyMs: quick.slow ?? "" }, off: { minLatencyMs: "" }, ready: Boolean(quick.slow), hint: "Runs as slow as the slowest 5%" },
    { label: "Costly", active: Boolean(query.minCostUsd), patch: { minCostUsd: quick.costly ?? "" }, off: { minCostUsd: "" }, ready: Boolean(quick.costly), hint: "Runs that cost 3× the typical run or more" },
  ] as { label: string; active: boolean; patch: TraceQuery; off: TraceQuery; ready: boolean; hint?: string }[];
  const quickText = quickSummary(quickChips.filter((chip) => chip.active).map((chip) => chip.label));
  // The same chips are drawn twice: in the toolbar from sm up, and as a 40px row under the header controls on phones. Both call update().
  const renderQuick = (onPhone: boolean) => (
    <div role="group" aria-label="Quick filters" className={onPhone ? "flex w-full gap-1.5 text-xs sm:hidden" : "flex gap-1.5 text-xs max-sm:hidden"}>
      {quickChips.map((chip) => (
        <button key={chip.label} type="button" aria-pressed={chip.active} disabled={!chip.ready && !chip.active} title={chip.hint}
          onClick={() => update(chip.active ? chip.off : chip.patch)}
          className={`${onPhone ? "h-10 min-w-0 flex-1" : "h-7"} rounded-md border px-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4D44D] disabled:opacity-40 ${chip.active ? "border-[#F4D44D] bg-[#232A34] text-white" : "border-[#262C35] text-[#C9CED6] hover:border-[#4A5260]"}`}>{chip.label}</button>
      ))}
    </div>
  );

  if (noRunsYet) {
    return (
      <div className="flex min-h-svh flex-col">
        <FirstTraceEmpty projectId={projectId} onSampleLoaded={() => setRefreshKey((key) => key + 1)} title="No traces yet" line="Connect your agent and run it once. The first trace shows up here by itself." />
      </div>
    );
  }

  return (
    <div className="flex min-h-svh flex-col bg-[#0B0D10] pb-16 font-[family-name:var(--font-geist-sans)] text-[13px] text-[#E6E9EE]">
      <SkipToTraces />
      <ShortcutHelpDialog page="tracing" open={helpOpen} onOpenChange={setHelpOpen} />
      <header className="flex flex-wrap items-center gap-2 border-b border-[#1F242C] px-4 py-2 max-sm:gap-1.5 max-sm:px-2 max-sm:py-1.5">
        <PageTitle>Tracing</PageTitle>
        <form
          className="flex min-w-[220px] flex-1 items-center gap-2 max-sm:min-w-0 max-sm:basis-full max-sm:min-h-10 rounded-md border border-[#262C35] bg-[#111418] px-2.5 focus-within:border-[#4A5260]"
          onSubmit={(event) => { event.preventDefault(); submitSearch(searchDraft.trim()); }}
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" className="size-4 text-[#8B93A1]" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
          <label htmlFor="trace-search" className="sr-only">Search traces</label>
          <SearchBox id="trace-search" inputRef={searchRef} value={searchDraft} onChange={(value) => { setSearchDraft(value); setSearchError(""); }}
            onApply={(patch) => update(patch)} onMeaning={!MEANING_SEARCH_ON || projectId === DEMO_PROJECT_ID ? undefined : (text) => setMeaning({ text, params: apiParams.toString() })} facets={facets} query={query} error={searchError}
            placeholder="Search text, errors or stack traces, or filter: model:sonnet  status:error  latency:>2s" />
          {aiAnswers && looksLikeSentence(searchDraft) ? <button type="button" disabled={wordsBusy} onClick={() => void askPlainWords()} title="Turn this sentence into filters. Uses one AI check on Uncoil's model; your own model key is not limited." className="shrink-0 rounded border border-[#4A5260] px-1.5 py-0.5 text-xs text-[#E6E9EE] hover:border-[#F4D44D] disabled:opacity-50">{wordsBusy ? "Working…" : "Words to filters"}</button> : null}
          {query.q ? <button type="button" className="text-xs text-[#8B93A1] hover:text-white" onClick={() => { setSearchDraft(""); update({ q: "" }); }}>Clear</button> : <kbd className="hidden rounded border border-[#262C35] px-1.5 font-mono text-[10px] text-[#6B7380] sm:block" aria-hidden="true">/</kbd>}
        </form>
        {/* Phones keep environment, range, Live and Refresh on one row that shares the width; a fixed window gets its own row so its dates fit. */}
        <div data-testid="trace-header-controls" className="contents max-sm:flex max-sm:w-full max-sm:flex-wrap max-sm:items-center max-sm:gap-1.5">
        <EnvironmentSwitch className="max-sm:min-w-0 max-sm:flex-[1.5]" projectId={projectId} value={decodeValues(query.environment).join(", ")} onChange={(environment) => update({ environment: environment ? encodeValues([environment]) : "" })} />
        <TimeRangePicker className={query.from ? "max-sm:order-1 max-sm:min-w-0 max-sm:basis-full" : "max-sm:min-w-0 max-sm:flex-[1.2]"} range={query.range ?? "90d"} from={query.from ? Number(query.from) : undefined} to={query.to ? Number(query.to) : undefined} now={now}
          onPreset={(id) => { setNow(Date.now()); writeTimeRange(projectId, { range: id }); update({ range: id, from: "", to: "" }); }}
          onCustom={pickWindow}
          onReset={() => { clearTimeWindow(projectId); update({ from: "", to: "" }); }} />
        <LiveToggle className="max-sm:min-w-0 max-sm:flex-1" live={live} fixedWindow={Boolean(query.from || query.to)} onToggle={() => { if (!live) setNow(Date.now()); setLive(!live); }} />
        <button type="button" onClick={() => setNow(Date.now())} className="h-8 rounded-md border border-[#262C35] px-2.5 text-xs text-[#C9CED6] hover:border-[#4A5260] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4D44D] max-sm:h-10 max-sm:min-w-10 max-sm:flex-1 max-sm:truncate max-sm:px-1.5">Refresh</button>
        </div>
        {renderQuick(true)}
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
                const active = query.failedOnly === "1" ? false : (query.status ?? "all") === value;
                return <button key={value} type="button" aria-pressed={active} onClick={() => update(value === "all" ? { status: "", failedOnly: "" } : { status: value })}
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
          {/* Phones: List/Chart, Filters and More share one row and the rest lives in the More sheet, so nothing scrolls sideways. */}
          <div data-testid="trace-toolbar" className="flex flex-wrap items-center gap-1.5 px-4 pt-2 max-sm:gap-1.5 max-sm:px-2 max-sm:pt-2">
            {projectId === DEMO_PROJECT_ID ? null : <a href={stepsHref} className="h-7 border border-[#262C35] px-2.5 py-1 text-xs max-sm:hidden text-[#C9CED6] hover:text-white" aria-label="Steps, opens with the current filters">Steps</a>}
            <div role="group" aria-label="Show traces as" className="flex max-w-full flex-wrap rounded-md border border-[#262C35] p-0.5 text-xs max-sm:min-w-0 max-sm:flex-[1.2] max-sm:flex-nowrap">
              {([["", "List"], ["chart", "Chart"]] as const).map(([mode, label]) => {
                const active = chartMode === (mode === "chart");
                return <button key={label} type="button" aria-pressed={active} onClick={() => update({ mode }, false)} className={`h-6 rounded px-2.5 max-sm:h-10 max-sm:min-w-10 max-sm:flex-1 max-sm:px-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4D44D] ${active ? "bg-[#232A34] text-white" : "text-[#8B93A1] hover:text-white"}`}>{label}</button>;
              })}
            </div>
            <button type="button" aria-expanded={filtersOpen} aria-label={`${filtersOpen ? "Hide filters" : "Show filters"}${activeFilters.length ? `, ${activeFilters.length} active` : ""}`} onClick={() => setFiltersOpen(!filtersOpen)}
              className={`${filtersOpen ? "hidden max-sm:flex" : ""} h-7 items-center whitespace-nowrap justify-center gap-1.5 rounded-md border border-[#262C35] px-2.5 text-xs text-[#C9CED6] hover:border-[#4A5260] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4D44D] max-sm:h-10 max-sm:min-w-10 max-sm:flex-1 max-sm:px-2`}>
              {filtersOpen ? "Hide filters" : "Show filters"}
              {activeFilters.length ? <span aria-hidden="true" className="min-w-4 rounded-sm bg-[#F4D44D] px-1 text-center text-[10px] font-semibold text-[#0B0D10] sm:hidden">{activeFilters.length}</span> : null}
            </button>
            {renderQuick(false)}
            {activeFilters.length ? <span aria-hidden="true" className="hidden max-sm:order-1 max-sm:block max-sm:basis-full" /> : null}
            {quickText ? <span role="status" className="hidden text-xs text-[#C9CED6] max-sm:order-1 max-sm:block max-sm:basis-full">{quickText}</span> : null}
            {activeFilters.map((filter) => (
              <button key={filter.key} type="button" onClick={() => update({ [filter.key]: "" })} className="flex h-7 items-center gap-2 max-sm:h-10 max-sm:order-1 max-sm:max-w-full rounded-md bg-[#1A1F27] px-2.5 text-xs text-[#E6E9EE] hover:bg-[#232A34] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4D44D]" aria-label={`Remove filter ${filter.label}`}>
                <span className="truncate">{filter.label}</span><span aria-hidden="true" className="text-[#8B93A1]">×</span>
              </button>
            ))}
            {activeFilters.length ? <button type="button" className="text-xs text-[#8B93A1] hover:text-white max-sm:order-1 max-sm:h-10 max-sm:px-2" onClick={() => update(Object.fromEntries(activeFilters.map((f) => [f.key, ""])))}>Clear all</button> : null}
            {/* From sm up the wrapper is transparent and these controls sit in the toolbar as before. On phones they open from the More button. */}
            <TraceMoreMenu activeCount={0}>
            {projectId === DEMO_PROJECT_ID ? null : <a href={stepsHref} data-more-close="" className="flex h-10 items-center justify-center border border-[#262C35] px-2.5 text-xs text-[#C9CED6] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4D44D] sm:hidden" aria-label="Steps, opens with the current filters">Steps</a>}
            <button type="button" data-more-close="" onClick={() => { const box = document.getElementById("trace-rows"); box?.scrollIntoView({ block: "start" }); box?.focus({ preventScroll: true }); }} className="h-7 rounded-md border border-[#262C35] px-2.5 text-xs text-[#C9CED6] hover:border-[#4A5260] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4D44D] max-sm:h-10 sm:hidden">Jump to traces</button>
            {/* The right-hand controls belong to the list. In Chart they stay in place, hidden and unfocusable, so the row does not reflow. */}
            <div className={`${chartMode ? "invisible contents max-sm:hidden" : "contents"}`}>
            <button type="button" data-more-close="" onClick={() => exportRows("csv")} disabled={!rows.length || loading || exporting} className="ml-auto h-7 max-sm:ml-0 max-sm:h-10 rounded-md border border-[#262C35] px-2.5 text-xs text-[#C9CED6] hover:border-[#4A5260] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4D44D] disabled:opacity-40" title="Download the traces that match the filters as CSV (up to 5,000)">Export CSV</button>
            <button type="button" data-more-close="" onClick={() => exportRows("json")} disabled={!rows.length || loading || exporting} className="h-7 max-sm:h-10 rounded-md border border-[#262C35] px-2.5 text-xs text-[#C9CED6] hover:border-[#4A5260] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4D44D] disabled:opacity-40" title="Download the traces that match the filters as JSON">Export JSON</button>
            <SavedViews projectId={projectId} target="traces" query={query} columns={columns} onApply={applyView} />
            <ColumnsMenu projectId={projectId} rangeParams={rangeParams} columns={columns} onToggle={toggleColumn}
              onReset={() => { setColumns(DEFAULT_COLUMNS); update({ columns: JSON.stringify(DEFAULT_COLUMNS) }, false); try { window.localStorage.removeItem(COLUMN_STORAGE); } catch {} }} />
            </div>
            </TraceMoreMenu>
          </div>

          <StatsStrip stats={stats} loading={!data} onErrors={() => update(errorRateFilter(stats))} />
          {stats?.unknownCostSteps && projectId !== DEMO_PROJECT_ID ? <div className="mx-4 mt-2 max-sm:mx-2"><UnpricedNote projectId={projectId} unknownSteps={stats.unknownCostSteps} /></div> : null}

          {/* Phones keep the chart behind the Chart toggle so the first screen shows traces. */}
          {chartMode ? null : <div className="max-sm:hidden"><TracesOverTime histogram={data?.histogram} range={data?.range} onZoom={pickWindow} /></div>}

          {meaning && !chartMode ? (
            <MeaningResults key={`${meaning.text}\n${meaning.params}`} projectId={projectId} query={meaning.text} params={meaning.params}
              onOpen={(runId) => update({ trace: runId }, false)} onClose={() => setMeaning(null)} />
          ) : null}

          {/* The three collapsed panels sit in one row of buttons; an open one takes the full width below it. */}
          {chartMode ? null : (
          <div data-testid="trace-panels" className={PANEL_ROW}>
            <GroupsPanel projectId={projectId} data={data ? data.errorGroups : undefined} open={errorsOpen} loading={loading} active={query.errorGroup} clock={clock}
              showResolved={query.showResolved === "1"} onResolved={() => { dashboardCache.invalidateProject(projectId); setRefreshKey((key) => key + 1); }} onToggleShowResolved={() => update({ showResolved: query.showResolved === "1" ? "" : "1" })}
              onToggle={toggleErrors} onLoadMore={nextGroupSize ? () => setGroupSize({ key: listKey, size: nextGroupSize }) : undefined} loadingMore={loading && errorLimit > ERROR_GROUP_SIZES[0]} onSuggest={(group) => { if (!group.sampleRunId) return; setFix({ runId: group.sampleRunId, question: fixQuestion(group) }); update({ trace: group.sampleRunId }, false); }} why={why && why.groupId === query.errorGroup ? why.text : undefined}
              onWhy={(group) => { // Totals only count every failed run while no group filter is on; a second click keeps the first answer.
                setWhy((current) => current?.groupId === group.id && query.errorGroup === group.id ? current : { groupId: group.id, text: whyFailingAnswer(group, query.errorGroup ? 0 : stats?.errors ?? 0) }); setPickedGroup({ id: group.id, label: errorGroupLabel(group) }); update({ errorGroup: group.id, trace: group.sampleRunId ?? "" }); }}
              onSelect={(group) => { setWhy(null); setPickedGroup({ id: group.id, label: errorGroupLabel(group) }); update({ errorGroup: query.errorGroup === group.id ? "" : group.id }); }} />
            <PathsPanel projectId={projectId} params={apiParams} defer={deferSummaries} open={pathsOpen} active={query.path} onToggle={() => setPathsOpen(!pathsOpen)}
              onSelect={(path) => { setPickedPath({ id: path.id, label: pathLabel(path) }); update({ path: query.path === path.id ? "" : path.id }); }} />
            <VersionsPanel projectId={projectId} params={apiParams} defer={deferSummaries} open={versionsOpen} active={query.version} clock={clock} onToggle={() => setVersionsOpen(!versionsOpen)}
              onSelect={(agent, version) => { setPickedVersion({ id: version.id, label: `${agent} v${version.number}` }); update({ version: query.version === version.id ? "" : version.id }); }} />
            {errorsOpen || pathsOpen || versionsOpen ? <PanelActions onCollapseAll={collapseAllPanels} /> : null}
          </div>
          )}

          {!chartMode && projectId !== DEMO_PROJECT_ID && rows.some((row) => row.environment === SAMPLE_ENVIRONMENT && row.tags?.includes(SAMPLE_TAG)) ? <SampleDataBanner projectId={projectId} onDone={() => setRefreshKey((key) => key + 1)} /> : null}

          <div id="trace-rows" tabIndex={-1} className={`${chartMode ? "min-h-0" : TABLE_REGION} flex-1 overflow-auto px-4 outline-none max-sm:px-2`}>
            {error ? (
              <LoadError message={error} onRetry={() => setNow(Date.now())} />
            ) : chartMode ? (
              <TraceCharts projectId={projectId} filterParams={activityParams} histogram={data?.histogram} range={data?.range} onZoom={pickWindow} />
            ) : !loading && rows.length === 0 && emptyState.kind === "range" ? (
              <div className="my-10"><EmptyNotice art="filtered" title={emptyState.title} description="Older traces may still be in this project. Widen the time range to see them."
                action="Show 90 days" onClick={() => { setNow(Date.now()); writeTimeRange(projectId, { range: "90d" }); update({ range: "90d", from: "", to: "" }); }} /></div>
            ) : !loading && rows.length === 0 ? (
              <div className="my-10"><EmptyNotice art="filtered" title="No traces in this range" description={emptyState.kind === "filtered" ? "Try removing a filter or widening the time range." : "Send traces with the Uncoil SDK and they appear here within seconds."}
                {...(emptyState.kind === "filtered"
                  ? { action: "Clear filters and show 30 days", onClick: () => { setStarredOnly(false); setSearchDraft(""); writeTimeRange(projectId, { range: "30d" }); update({ ...Object.fromEntries(activeFilters.map((f) => [f.key, ""])), q: "", range: "30d" }); } }
                  : { action: projectId === DEMO_PROJECT_ID ? "Back to the overview" : "Open quickstart", href: projectId === DEMO_PROJECT_ID ? `${DEMO_BASE_PATH}` : `/dashboard/${projectId}/quickstart` })} /></div>
            ) : (
              <>
              {feedback.failed ? <p role="alert" className="mt-3 text-xs text-[#FF8A8A]">{feedback.failed}</p> : null}
              {projectId !== DEMO_PROJECT_ID && ticked.length > 0 ? <BatchBar projectId={projectId} runIds={ticked} onClear={() => setPicked([])} /> : null}
              <PhoneListBar totals={`${totalErrors}, p50 ${formatDuration(totals.p50Ms)}`} columns={columns}
                sort={query.sort ?? "startedAt"} dir={(query.dir ?? "desc") === "asc" ? "asc" : "desc"} onSort={sortBy} />
              <table className="mt-2 w-full min-w-[900px] border-separate border-spacing-0 text-[13px] max-sm:mt-0 max-sm:block max-sm:min-w-0">
                <thead className="sticky top-0 z-10 bg-[#0B0D10] max-sm:hidden">
                  <tr className="text-left text-xs text-[#8B93A1]">
                    {projectId !== DEMO_PROJECT_ID ? <th scope="col" className="w-8 border-b border-[#1F242C] px-2.5 py-1"><input type="checkbox" className="block" aria-label="Select all runs on this page" checked={rows.length > 0 && rows.every((row) => ticked.includes(row.runId))} onChange={() => setPicked(togglePage(ticked, rows.map((row) => row.runId)))} /></th> : null}
                    {columns.map((id) => {
                      const label = columnLabel(id);
                      const sortKey = id === "feedback" ? "" : id;
                      const active = sortKey && (query.sort ?? "startedAt") === sortKey;
                      return (
                        <th key={id} scope="col" className="whitespace-nowrap border-b border-[#1F242C] px-2.5 py-1 font-medium" aria-sort={active ? ((query.dir ?? "desc") === "asc" ? "ascending" : "descending") : undefined}>
                          {sortKey ? <button type="button" onClick={() => sortBy(sortKey)} className={`flex items-center gap-1 hover:text-white max-sm:min-h-10 ${active ? "text-white" : ""}`}>{label}<span aria-hidden="true">{active ? ((query.dir ?? "desc") === "asc" ? "↑" : "↓") : "↕"}</span></button> : label}
                        </th>
                      );
                    })}
                  </tr>
                  <tr className="h-6 text-left font-mono text-xs text-[#C9CED6]" data-testid="trace-totals">
                    {projectId !== DEMO_PROJECT_ID ? <td className="border-b border-[#1F242C] bg-[#10141A]" /> : null}
                    {columns.map((id, index) => (
                      <td key={id} className="whitespace-nowrap border-b border-[#1F242C] bg-[#10141A] px-2.5 py-0.5">
                        {index === 0 ? <span className="whitespace-nowrap" title={`Totals for the ${totals.count} traces listed on this page, after filters`}>Totals</span>
                          : id === "status" ? totalErrors
                          : id === "cost" ? costText(totals.costUsd, totals.unknownCostSteps)
                          : id === "latency" ? `p50 ${formatDuration(totals.p50Ms)}` : null}
                      </td>
                    ))}
                  </tr>
                </thead>
                <tbody className={`${loading ? "opacity-60" : ""} max-sm:block`} aria-busy={loading}>
                  {/* Until the first answer arrives, placeholder rows of the real row height hold the space the rows will fill. */}
                  {!data && loading ? Array.from({ length: SKELETON_ROWS }, (_, index) => (
                    <tr key={`skeleton-${index}`} aria-hidden="true" data-testid="trace-skeleton-row" className="h-7 sm:pointer-coarse:h-[37px] max-sm:flex max-sm:h-16 max-sm:items-center max-sm:gap-3 max-sm:border-b max-sm:border-[#171B21]">
                      {projectId !== DEMO_PROJECT_ID ? <td className="border-b border-[#171B21] px-2.5 max-sm:border-b-0 max-sm:px-1"><span className="block size-3.5 bg-[#1A1F27]" /></td> : null}
                      {columns.map((id, position) => <td key={id} className={`border-b border-[#171B21] px-2.5 max-sm:border-b-0 max-sm:px-0 ${position < 2 ? "max-sm:flex-1" : "max-sm:hidden"}`}><span className="block h-3 w-3/4 max-w-[160px] animate-pulse bg-[#1A1F27]" /></td>)}
                    </tr>
                  )) : null}
                  {rows.map((row) => (
                    <tr key={row.runId} data-run-id={row.runId} aria-selected={selected === row.runId} tabIndex={0} aria-label={`${traceRowLabel(row, failedCheckLabel(failedChecksFor(feedback, row.runId)))}${feedback.checksIncomplete?.[row.runId] ? `. ${OLDER_CHECKS_NOT_READ}` : ""}`}
                      className={`cursor-pointer transition-colors duration-700 ${phoneRowClass(projectId !== DEMO_PROJECT_ID)} ${selected === row.runId ? "bg-[#161B22] shadow-[inset_3px_0_0_#F4D44D]" : fresh.has(row.runId) ? "bg-[#1F2A1F]" : runEndedFailed(row) ? "bg-[#1A1012] shadow-[inset_3px_0_0_#FF8A8A] hover:bg-[#241518]" : "hover:bg-[#12161C]"}`}
                      onClick={() => update({ trace: row.runId }, false)}
                      onPointerEnter={() => hoverRow(row.runId)} onPointerDown={() => void prefetchSpans(projectId, row.runId).catch(() => undefined)} onPointerLeave={() => hoverRow(null)} onFocus={() => hoverRow(row.runId)}
                      onKeyDown={(event) => {
                        // Enter or Space on the row itself opens it; keys on links and buttons inside the row keep their own action.
                        if (event.target !== event.currentTarget || (event.key !== "Enter" && event.key !== " ")) return;
                        event.preventDefault();
                        update({ trace: row.runId }, false);
                      }}>
                      {projectId !== DEMO_PROJECT_ID ? <td className={`border-b border-[#171B21] px-2.5 ${ROW_CELL} align-middle ${PHONE_BOX_CLASS}`} onClick={(event) => event.stopPropagation()}><label className="flex items-center max-sm:size-10 max-sm:justify-center"><input type="checkbox" className="max-sm:size-5" aria-label={`Select run ${row.traceName || row.runId}`} checked={ticked.includes(row.runId)} onChange={() => setPicked(toggleRun(ticked, row.runId))} /></label></td> : null}
                      {columns.map((id) => <td key={id} className={`max-w-[320px] truncate border-b border-[#171B21] px-2.5 ${ROW_CELL} align-middle ${phoneCellClass(id, projectId !== DEMO_PROJECT_ID)}`}>{cell(id, row, update, clock, feedback, projectId, costScale, costsByAgent)}</td>)}
                      {/* A phone entry always shows its identity: a column switched off on desktop still fills its slot there. */}
                      {PHONE_IDS.filter((id) => !columns.includes(id)).map((id) => <td key={`phone-${id}`} className={`truncate sm:hidden ${phoneCellClass(id, projectId !== DEMO_PROJECT_ID)}`}>{cell(id, row, update, clock, feedback, projectId, costScale, costsByAgent)}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
              <div aria-hidden="true" className="h-16 sm:hidden" />
              </>
            )}
          </div>

          {chartMode ? null : <footer className={`${loading && !data ? "hidden" : "flex"} flex-wrap items-center justify-between gap-3 border-t max-sm:pr-20 border-[#1F242C] px-4 py-2 text-xs text-[#8B93A1]`}>
            <span className="min-w-[7rem]">{loading ? "Loading…" : `${compactNumber(total)} traces`}</span>
            <div className="flex items-center gap-3">
              <label className="flex items-center gap-2">Rows
                <select value={pageSize} onChange={(event) => update({ pageSize: event.target.value })} className="h-7 max-sm:h-11 rounded-md border border-[#262C35] bg-[#111418] px-2 text-[#E6E9EE]">
                  {PAGE_SIZES.map((size) => <option key={size} value={size}>{size}</option>)}
                </select>
              </label>
              <span>Page {page + 1} of {pageCount}</span>
              <button type="button" aria-label="Previous page" disabled={page === 0} onClick={() => update({ page: String(page - 1) }, false)} className="h-7 w-7 rounded-md border border-[#262C35] disabled:opacity-40 max-sm:h-11 max-sm:w-11 max-sm:shrink-0">‹</button>
              <button type="button" aria-label="Next page" disabled={page + 1 >= pageCount} onClick={() => update({ page: String(page + 1) }, false)} className="h-7 w-7 rounded-md border border-[#262C35] disabled:opacity-40 max-sm:h-11 max-sm:w-11 max-sm:shrink-0">›</button>
            </div>
          </footer>}
        </section>

        {selected ? (
          <TracePanel
            key={selected} projectId={projectId} runId={selected} askQuestion={fix?.runId === selected ? fix.question : undefined}
            summary={rows.find((row) => row.runId === selected)} initialStepId={query.step}
            view={traceView} onView={(view) => update({ view: view === "tree" ? "" : view }, false)}
            onClose={closeTrace}
            onFilter={(key, value) => update({ [key]: encodeValues([value]), trace: "" })}
            onOpenRun={(runId) => update({ trace: runId, step: "" }, false)}
            onStep={selectIndex}
            hasPrev={selectedIndex > 0}
            hasNext={selectedIndex < rows.length - 1}
          />
        ) : null}
      </div>
    </div>
  );
}

export function cell(id: string, row: TraceRow, update: (patch: TraceQuery, resetPage?: boolean) => void, clock: number, feedback: FeedbackState, projectId: string, costScale: { max: number; median: number }, costsByAgent: Map<string, number[]>) {
  const link = (key: string, value: string) => value
    ? <button type="button" className="max-sm:min-h-10 truncate text-[#8AB4FF] hover:underline" onClick={(event) => { event.stopPropagation(); update({ [key]: encodeValues([value]) }); }}>{value}</button>
    : <span className="text-[#4A5260]">—</span>;
  switch (id) {
    case "startedAt": return <time dateTime={new Date(parseTime(row.startedAt)).toISOString()} title={fullTimestamp(row.startedAt)} className="font-mono text-xs text-[#C9CED6]"><span className="max-sm:hidden">{relativeTime(row.startedAt, clock)}</span><span className="sm:hidden">{relativeTime(row.startedAt, clock).replace(/(\d{1,2}:\d{2}):\d{2}/, "$1")}</span></time>;
    case "status": return <StatusCell row={row} failedCheck={failedCheckLabel(failedChecksFor(feedback, row.runId))} passedChecks={feedback.passedChecks[row.runId]} checksLoaded={feedback.checksLoaded} checksIncomplete={Boolean(feedback.checksIncomplete?.[row.runId])} />;
    case "name": return <span className="block truncate font-medium" title={row.traceName || row.runId}>{row.traceName || <span className="font-mono text-xs text-[#8B93A1]">{row.runId.slice(0, 12)}</span>}{previewText(row.inputPreview) ? <span className="ml-2 font-normal text-[#8B93A1] sm:hidden">{previewText(row.inputPreview)}</span> : null}</span>;
    case "input": return <span className="text-[#C9CED6]">{previewText(row.inputPreview) || <span className="text-[#4A5260]">—</span>}</span>;
    case "output": return <span className="text-[#C9CED6]">{previewText(row.outputPreview) || <span className="text-[#4A5260]">—</span>}</span>;
    case "feedback": return projectId === DEMO_PROJECT_ID ? <span className="text-[#4A5260]">—</span> : <FeedbackCell runId={row.runId} feedback={feedback} />;
    case "latency": return <span className="font-mono text-xs">{formatDuration(row.durationMs)}</span>;
    case "cost": {
      const value = Number(row.totalCostUsd) || 0;
      const high = value > 0 && costScale.median > 0 && value >= costScale.median * 3;
      const unpricedRun = projectId !== DEMO_PROJECT_ID && value <= 0 && Number(row.unknownCostSteps) > 0;
      const noTokens = runSentNoTokens(row, runEndedFailed(row));
      const outlier = row.traceName ? costOutlier(value, costsByAgent.get(row.traceName) ?? []) : null;
      return (
        <span className="flex min-w-[96px] flex-col gap-0.5 max-sm:min-w-0" title={costNote(row.unknownCostSteps) ?? (noTokens ? NO_TOKENS_NOTE : high ? "Costs 3× or more than the typical run on this page" : undefined)}>
          <span className="flex items-baseline gap-2">
          <span className={`font-mono text-xs ${high ? "font-bold text-[#F4D44D]" : ""}`}>{unpricedRun ? <Link href={`/dashboard/${encodeURIComponent(projectId)}/settings?tab=model-prices`} onClick={(event) => event.stopPropagation()} className="text-[#E8D88A] underline underline-offset-2 hover:text-white">Add a price</Link> : costText(value, row.unknownCostSteps)}{high ? " ▲" : ""}</span>
          {noTokens ? <span className="whitespace-nowrap text-[11px] text-[#8B93A1]">{NO_TOKENS}</span> : null}
          {outlier ? <span className="whitespace-nowrap rounded bg-[#3A331A] max-sm:hidden px-1.5 font-mono text-[10px] text-[#F4D44D]" title={`${outlier.toFixed(1)}x the median cost of ${row.traceName} runs on this page`}>{Math.floor(outlier)}x median</span> : null}
          </span>
          <span aria-hidden="true" className="block h-0.5 w-full max-sm:hidden bg-[#1A1F27]"><span className={`block h-full ${high ? "bg-[#F4D44D]" : "bg-[#4A5260]"}`} style={{ width: `${costScale.max > 0 ? Math.max(2, Math.round((value / costScale.max) * 100)) : 0}%` }} /></span>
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
  const tiles: Array<{ label: string; value: string; hint?: string; tone?: string; onClick?: () => void; title?: string }> = [
    { label: "Traces", value: stats ? compactNumber(stats.traces) : "—" },
    { label: "Error rate", value: stats ? `${(errorRate * 100).toFixed(errorRate && errorRate < 0.1 ? 1 : 0)}%` : "—", hint: stats ? errorRateHint(stats) : undefined, tone: errorRate > 0 ? "text-[#FF8A8A]" : undefined, onClick: stats?.errors || stats?.recovered ? onErrors : undefined, title: stats?.errors ? "Show only the runs that ended failed" : "Show the runs that hit an error" },
    { label: "Latency p50", value: stats && stats.traces > stats.runningTraces ? formatDuration(stats.p50DurationMs) : "—", hint: stats?.runningTraces ? `${compactNumber(stats.runningTraces)} running` : undefined },
    { label: "Latency p95", value: stats && stats.traces > stats.runningTraces ? formatDuration(stats.p95DurationMs) : "—", hint: stats?.runningTraces ? `${compactNumber(stats.runningTraces)} running` : undefined },
    { label: "Latency p99", value: stats && stats.traces > stats.runningTraces ? formatDuration(stats.p99DurationMs) : "—", hint: stats?.runningTraces ? `${compactNumber(stats.runningTraces)} running` : undefined },
    { label: "Total cost", value: stats ? costText(stats.totalCostUsd, stats.unknownCostSteps) : "—", hint: stats?.unknownCostSteps ? "some steps have no price" : stats?.traces ? `${formatCost(stats.totalCostUsd / stats.traces)} per trace` : undefined },
    { label: "Tokens", value: stats ? compactNumber(stats.inputTokens + stats.outputTokens) : "—", hint: stats ? `${compactNumber(stats.inputTokens)} in · ${compactNumber(stats.outputTokens)} out` : undefined },
  ];
  return (
    <section aria-label="Summary for this range" aria-busy={loading} className="mx-4 mt-2 max-sm:mx-2">
      {/* Computers: equal boxes that share the row and wrap when it is narrow. Phones: a strip to swipe. */}
      <div className="flex gap-px overflow-hidden rounded-lg border border-[#1F242C] bg-[#1F242C] sm:flex-wrap max-sm:max-h-16 max-sm:overflow-x-auto max-sm:[scrollbar-width:none] max-sm:[&::-webkit-scrollbar]:hidden">
        {tiles.map((tile) => {
          const body = (
            <>
              <span className="block whitespace-nowrap text-xs text-[#8B93A1]">{tile.label}</span>
              <span className={`mt-0.5 block whitespace-nowrap font-mono text-[15px] leading-5 ${tile.tone ?? "text-[#E6E9EE]"}`}>{tile.value}</span>
              {/* The detail line keeps its height before the numbers arrive, so the boxes do not grow. Phones drop it. */}
              <span className="mt-0.5 block h-4 truncate text-[11px] tabular-nums text-[#8B93A1] max-sm:hidden">{tile.hint ?? ""}</span>
            </>
          );
          const shape = "min-w-0 bg-[#0E1115] px-3 sm:flex-[1_1_110px] sm:py-2 max-sm:w-28 max-sm:shrink-0 max-sm:py-1.5";
          const title = [tile.hint, tile.title].filter(Boolean).join(". ") || undefined;
          return tile.onClick ? (
            <button key={tile.label} type="button" onClick={tile.onClick} title={title} className={`${shape} text-left hover:bg-[#12161C] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#F4D44D] max-sm:min-h-10`}>{body}</button>
          ) : (
            <div key={tile.label} title={title} className={shape}>{body}</div>
          );
        })}
      </div>
    </section>
  );
}
