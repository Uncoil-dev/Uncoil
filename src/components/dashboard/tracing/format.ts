import { errorRateShare } from "../../../lib/error-rate.ts";
import { failedStepIds } from "../../../lib/failed-steps.ts";
import { cacheTokensFrom } from "../../../../convex/modelPricing.ts";

export function formatDuration(ms: number | null | undefined) {
  const value = Number(ms ?? 0);
  if (!Number.isFinite(value) || value <= 0) return "0 ms";
  if (value < 999.5) return `${Math.round(value)} ms`;
  if (value < 59_950) return `${(value / 1000).toFixed(value < 10_000 ? 2 : 1)} s`;
  if (value >= 86_400_000) return `${Math.floor(value / 86_400_000)}d ${Math.floor(value % 86_400_000 / 3_600_000)}h`;
  if (value >= 3_600_000) return `${Math.floor(value / 3_600_000)}h ${Math.floor(value % 3_600_000 / 60_000)}m`;
  const seconds = Math.floor(Math.max(value, 60_000) / 1000);
  return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

export function formatCost(usd: number | null | undefined) {
  const value = Number(usd ?? 0);
  if (!value) return "$0";
  if (value > 0 && value < 0.000005) return "<$0.00001";
  if (value < 0.01) return `$${value.toFixed(5)}`;
  return `$${value.toFixed(value < 1 ? 4 : 2)}`;
}

/**
 * A summed cost, honest about steps that have no price: "$0.25+" when some are left out, and "No price yet" when all
 * are. A real zero with nothing left out stays $0. Where it can be a link, it reads "Add a price" instead.
 */
export function costText(usd: number | null | undefined, unknownSteps: number | string | null | undefined, format: (usd: number) => string = formatCost) {
  const known = Number(usd) || 0;
  if (!(Number(unknownSteps) > 0)) return format(known);
  return known > 0 ? `${format(known)}+` : NO_PRICE;
}

/** Shown in place of a cost when nothing in it has a price. */
export const NO_PRICE = "No price yet";

/** Beside a $0 on a model call that came without token counts, so a real call does not look free. */
export const NO_TOKENS = "no tokens sent";
export const NO_TOKENS_NOTE = "A cost is worked out from tokens, and none were sent, so this counts as $0. Send the token counts from the model's reply to see what it costs.";

type Counted = { modelId?: string; costUsd?: number | null; inputTokens?: number | null; outputTokens?: number | null };
const nothingCounted = (it: Counted) => Boolean(it.modelId) && !Number(it.costUsd) && !Number(it.inputTokens) && !Number(it.outputTokens);

/** True for a model call that answered but reported no tokens and no cost. A failed call may really have used none. */
export function sentNoTokens(step: Counted & { spanType?: string; errorType?: string | null; metadata?: string | object | null }): boolean {
  return ["llm", "llm_call"].includes((step.spanType ?? "").toLowerCase()) && !step.errorType && !unpriced(step.metadata) && nothingCounted(step);
}

/** The same for a whole run: it named a model, and none of its steps reported tokens or a cost. */
export function runSentNoTokens(run: Omit<Counted, "costUsd"> & { totalCostUsd: number; unknownCostSteps?: number }, failed: boolean): boolean {
  return !failed && !Number(run.unknownCostSteps) && nothingCounted({ ...run, costUsd: run.totalCostUsd });
}

/** The export column that says how much of a cost is missing. */
export const UNKNOWN_STEPS_HEADER = "Steps without a price";

/** A spreadsheet cell for a summed cost: the known part as a number, empty when nothing is known, so an unknown never exports as 0. */
export function costCell(usd: number, unknownSteps: number | null | undefined): number | "" {
  return usd > 0 || !(Number(unknownSteps) > 0) ? usd : "";
}

/** Why a cost is not complete and what to do, or undefined when it is. */
export function costNote(unknownSteps: number | string | null | undefined) {
  const count = Number(unknownSteps) || 0;
  if (count <= 0) return undefined;
  return `${count.toLocaleString("en-US")} ${count === 1 ? "step has" : "steps have"} no price, so ${count === 1 ? "it is" : "they are"} not in the total. Add a price for the model under Settings, Model prices, or check the cost function in your code. A new price applies to new runs.`;
}

/** Errors, cost and median latency across the listed runs; null latency when there are none. The failed steps of runs that finished or are still going are counted apart from errors. */
export function traceTotals(rows: { errorCount?: number | string | null; recovered?: number | boolean | string; running?: number | boolean | string; totalCostUsd?: number | string | null; unknownCostSteps?: number | null; durationMs?: number | string | null }[]) {
  const durations = rows.map((row) => Number(row.durationMs) || 0).sort((a, b) => a - b);
  const mid = Math.floor(durations.length / 2);
  const p50 = !durations.length ? null : durations.length % 2 ? durations[mid] : (durations[mid - 1] + durations[mid]) / 2;
  const errorsIn = (listed: typeof rows) => listed.reduce((sum, row) => sum + (Number(row.errorCount) || 0), 0);
  return {
    count: rows.length,
    errors: errorsIn(rows.filter((row) => !runRecovered(row) && !runRunning(row))),
    failedSteps: errorsIn(rows.filter((row) => runRecovered(row) || runRunning(row))),
    costUsd: rows.reduce((sum, row) => sum + (Number(row.totalCostUsd) || 0), 0),
    unknownCostSteps: rows.reduce((sum, row) => sum + (Number(row.unknownCostSteps) || 0), 0),
    p50Ms: p50,
  };
}

export const OUTLIER_MIN_PEERS = 10;
export const OUTLIER_FACTOR = 3;

/**
 * How many times the median a run's cost is among runs of the same agent, or null when it is not an outlier.
 * Needs at least OUTLIER_MIN_PEERS priced runs (including this one) and a multiple of OUTLIER_FACTOR or more.
 */
export function costOutlier(cost: number, peerCosts: number[]): number | null {
  const peers = peerCosts.filter((value) => Number.isFinite(value) && value > 0).sort((a, b) => a - b);
  if (peers.length < OUTLIER_MIN_PEERS || !(cost > 0)) return null;
  const mid = Math.floor(peers.length / 2);
  const median = peers.length % 2 ? peers[mid] : (peers[mid - 1] + peers[mid]) / 2;
  const multiple = cost / median;
  return multiple >= OUTLIER_FACTOR ? multiple : null;
}

/**
 * Thresholds behind the Slow and Costly quick filters, taken from the current results.
 * Slow starts at the p95 latency; Costly starts at OUTLIER_FACTOR times the median priced run.
 * A value is null when the results have nothing to compare against.
 */
export function quickFilterThresholds(p95DurationMs: number, runCosts: number[]) {
  const slow = Number(p95DurationMs) > 0 ? String(Math.round(Number(p95DurationMs))) : null;
  const peers = runCosts.filter((value) => Number.isFinite(value) && value > 0).sort((a, b) => a - b);
  if (!peers.length) return { slow, costly: null };
  const mid = Math.floor(peers.length / 2);
  const median = peers.length % 2 ? peers[mid] : (peers[mid - 1] + peers[mid]) / 2;
  return { slow, costly: String(Number((median * OUTLIER_FACTOR).toPrecision(3))) };
}

/** Share of a run's cost spent in one step, e.g. "62%"; "<1%" for tiny shares, empty when there is nothing to compare. */
export function costShareLabel(stepCostUsd: number, runCostUsd: number) {
  const step = Number(stepCostUsd), run = Number(runCostUsd);
  if (!(step > 0) || !(run > 0)) return "";
  const pct = Math.min(100, (step / run) * 100);
  return pct < 1 ? "<1%" : `${Math.round(pct)}%`;
}

/** Share of calls that failed, as a percentage string; "—" when there were no calls. */
export function formatErrorRate(errors: number | null | undefined, calls: number | null | undefined) {
  const total = Number(calls ?? 0);
  if (!(total > 0)) return "—";
  const pct = (Math.min(Math.max(Number(errors ?? 0), 0), total) / total) * 100;
  if (pct === 0) return "0%";
  if (pct < 0.1) return "<0.1%";
  return `${pct < 10 ? pct.toFixed(1) : Math.round(pct)}%`;
}

export function compactNumber(value: number | null | undefined) {
  return new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(Number(value ?? 0));
}

export type TokenSplit = { fresh: number; cacheRead: number; cacheWrite: number; output: number; cacheHitPct: number | null };

/**
 * Splits a step's tokens into fresh input, cache reads, cache writes and output. Cache counts come from the step metadata;
 * like the pricing, they count as part of the input unless they are larger than it (then the source counted them apart).
 * cacheHitPct is the share of input tokens read from the cache, or null when the step has no input.
 */
export function tokenSplit(span: { inputTokens?: number; outputTokens?: number; metadata?: string }): TokenSplit {
  const cache = cacheTokensFrom(parsePayload(span.metadata));
  const reported = Math.max(0, Number(span.inputTokens ?? 0) || 0);
  const input = cache.read + cache.write > reported ? reported + cache.read + cache.write : reported;
  return {
    fresh: input - cache.read - cache.write,
    cacheRead: cache.read,
    cacheWrite: cache.write,
    output: Math.max(0, Number(span.outputTokens ?? 0) || 0),
    cacheHitPct: input > 0 ? Math.round((cache.read / input) * 100) : null,
  };
}

/** Token split of a whole run: the sum of its steps, with the hit rate taken over all input. */
export function runTokenSplit(spans: Array<{ inputTokens?: number; outputTokens?: number; metadata?: string }>): TokenSplit {
  const total = { fresh: 0, cacheRead: 0, cacheWrite: 0, output: 0 };
  for (const span of spans) {
    const split = tokenSplit(span);
    total.fresh += split.fresh; total.cacheRead += split.cacheRead; total.cacheWrite += split.cacheWrite; total.output += split.output;
  }
  const input = total.fresh + total.cacheRead + total.cacheWrite;
  return { ...total, cacheHitPct: input > 0 ? Math.round((total.cacheRead / input) * 100) : null };
}

export const PAGE_SIZES = [25, 50, 100, 200];

/** Page and rows per page from the URL: only the offered page sizes (default 50) and whole pages from 0 up. */
export function listPaging(query: { page?: string; pageSize?: string }) {
  const page = Number(query.page ?? 0), pageSize = Number(query.pageSize ?? 50);
  return { page: Number.isInteger(page) && page >= 0 ? page : 0, pageSize: PAGE_SIZES.includes(pageSize) ? pageSize : 50 };
}

/** URL keys that only change the open trace panel or the table layout, never which traces the list shows. */
const PANEL_ONLY_KEYS = new Set(["trace", "view", "step", "ask", "savedView", "columns", "panel"]);

/** The part of the Tracing URL that decides the list request, so opening, closing or moving between traces does not reload the list. */
export function listQuery<T extends Record<string, string>>(query: T): Record<string, string> {
  return Object.fromEntries(Object.entries(query).filter(([key]) => !PANEL_ONLY_KEYS.has(key)).sort(([a], [b]) => a.localeCompare(b)));
}

/** Tinybird returns "YYYY-MM-DD hh:mm:ss" in UTC; show it in the viewer's local time. */
export function formatTime(value: string) {
  const parsed = parseTime(value);
  if (!Number.isFinite(parsed)) return value;
  return new Date(parsed).toLocaleString([], { month: "short", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

/** Hover text for relative times: the exact UTC instant in ISO form, then the viewer's local time. Invalid input is returned unchanged. */
export function fullTimestamp(value: string | number) {
  const parsed = typeof value === "number" ? value : parseTime(value);
  if (!Number.isFinite(parsed)) return String(value);
  const iso = new Date(parsed).toISOString().replace(/\.\d{3}Z$/, "Z");
  return `${iso} (${new Date(parsed).toLocaleString([], { dateStyle: "medium", timeStyle: "medium" })})`;
}

export function parseTime(value: string) {
  return Date.parse(value.includes("T") ? value : `${value.replace(" ", "T")}Z`);
}

/** "just now", "42s ago", "5m ago", "3h ago"; older than a day falls back to the absolute local time. */
export function relativeTime(value: string, now: number) {
  const parsed = parseTime(value);
  if (!Number.isFinite(parsed)) return value;
  const seconds = Math.max(0, Math.round((now - parsed) / 1000));
  if (seconds < 5) return "just now";
  if (seconds < 60) return `${seconds}s ago`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86_400) return `${Math.floor(seconds / 3600)}h ago`;
  return formatTime(value);
}

/** Accessible name for a step row: its name, type, whether it failed, and when it ran. */
export function stepRowLabel(row: { name: string; type: string; errors: number; createdAt: string }) {
  return `${row.name}, ${row.type}, ${Number(row.errors) > 0 ? "failed" : "succeeded"}, ${formatTime(row.createdAt)}`;
}

const PLAIN_NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i;

/** RFC 4180 CSV; cells are quoted and leading formula characters are neutralised for spreadsheet safety. Plain numbers (such as -0.5) are left intact so they stay numeric. */
export function toCsv(header: string[], rows: Array<Array<string | number>>) {
  const cell = (value: string | number) => {
    const text = String(value ?? "");
    const safe = /^[=+\-@\t\r]/.test(text) && !PLAIN_NUMBER.test(text) ? `'${text}` : text;
    return `"${safe.replace(/"/g, '""')}"`;
  };
  return [header, ...rows].map((row) => row.map(cell).join(",")).join("\r\n");
}

export type RunCsvInput = {
  runId: string;
  status: string;
  primaryModel?: string | null;
  sessionId?: string | null;
  spanCount: number;
  totalCostUsd: number;
  startedAt: string | number;
};

const RUN_STATUS_FILTERS = ["all", "running", "completed", "failed", "cancelled"] as const;
export type RunStatusFilter = (typeof RUN_STATUS_FILTERS)[number];

/** Reads a status filter from a URL value; unknown values mean "all" so the runs query never gets an invalid status. */
export function parseRunStatusFilter(value: string | null | undefined): RunStatusFilter {
  return RUN_STATUS_FILTERS.find((status) => status === value) ?? "all";
}

export type RunStatusCounts = Record<RunStatusFilter, number> & {
  cappedByStatus?: Record<RunStatusFilter, boolean>;
};

/** Runs table filters other than status. Days defaults to "30". */
export type RunsNarrowingFilters = {
  q?: string;
  days?: string;
  model?: string;
  session?: string;
  environment?: string;
  release?: string;
  minCost?: string;
  minSpans?: string;
};

/** True when any filter other than status narrows the runs list. */
export function hasRunsNarrowingFilter({ days, ...rest }: RunsNarrowingFilters) {
  if (days !== undefined && days !== "30") return true;
  return Object.values(rest).some((value) => Boolean(value?.trim()));
}

/**
 * The " of N" part of the runs table pager. Counts cover the whole project per
 * status, so the total is left out once another filter narrows the list.
 */
export function runsPageTotalLabel({
  counts,
  status,
  pageSize,
  filters,
}: {
  counts: RunStatusCounts | null | undefined;
  status: RunStatusFilter;
  pageSize: number;
  filters: RunsNarrowingFilters;
}) {
  if (!counts || hasRunsNarrowingFilter(filters)) return "";
  const totalPages = Math.max(1, Math.ceil(counts[status] / pageSize));
  return ` of ${totalPages}${counts.cappedByStatus?.[status] ? "+" : ""}`;
}

/** CSV for the runs table export, with formula-safe cells. */
export function runsToCsv(runs: RunCsvInput[]) {
  return toCsv(
    ["run_id", "status", "model", "session_id", "spans", "cost_usd", "started_at"],
    runs.map((run) => [run.runId, run.status, run.primaryModel ?? "", run.sessionId ?? "", run.spanCount, run.totalCostUsd, run.startedAt]),
  );
}

/** CSV downloads start with a UTF-8 byte order mark so Excel decodes non-ASCII text correctly. */
export function downloadBody(body: string, type: string) {
  return type.startsWith("text/csv") && !body.startsWith("\uFEFF") ? `\uFEFF${body}` : body;
}

export function downloadFile(name: string, body: string, type: string) {
  const url = URL.createObjectURL(new Blob([downloadBody(body, type)], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** One-line preview of a JSON or text payload: the last user/assistant message text when it is a chat. */
export function previewText(raw: string | null | undefined) {
  if (!raw) return "";
  const parsed = callInput(parsePayload(raw));
  const messages = chatMessages(parsed);
  const text = messages ? messages[messages.length - 1]?.content ?? "" : typeof parsed === "string" ? parsed : JSON.stringify(parsed);
  return text.replace(/\s+/g, " ").trim().slice(0, 160);
}

/** True when the SDK left message content out on purpose (UNCOIL_CAPTURE_CONTENT=false marks span metadata with contentRecorded: false). */
export function contentNotRecorded(metadata: string | object | null | undefined): boolean {
  const parsed = typeof metadata === "string" ? parsePayload(metadata) : metadata;
  return typeof parsed === "object" && parsed !== null && (parsed as { contentRecorded?: unknown }).contentRecorded === false;
}

/** True when ingest worked out the step's cost from public list prices (no cost sent, no project price for the model). */
export function listPriced(metadata: string | object | null | undefined): boolean {
  const parsed = typeof metadata === "string" ? parsePayload(metadata) : metadata;
  return typeof parsed === "object" && parsed !== null && (parsed as { costSource?: unknown }).costSource === "list";
}

/** True when the step's cost could not be worked out: no price for its model, or its cost function gave no usable number. */
export function unpriced(metadata: string | object | null | undefined): boolean {
  const parsed = typeof metadata === "string" ? parsePayload(metadata) : metadata;
  return typeof parsed === "object" && parsed !== null && (parsed as { costSource?: unknown }).costSource === "none";
}

/** True for a step that makes its run's cost incomplete; the same rule as UNKNOWN_COST in lib/trace-list-sql.ts. */
export function unknownCostStep(step: { costUsd?: number | null; modelId?: string; spanType?: string; inputTokens?: number | null; outputTokens?: number | null; metadata?: string | object | null }): boolean {
  if (Number(step.costUsd)) return false;
  const repeatsChildCalls = !step.modelId && step.spanType !== "llm_call" && Number(step.inputTokens ?? 0) + Number(step.outputTokens ?? 0) > 0;
  return !repeatsChildCalls && unpriced(step.metadata);
}

export const NO_PRICE_NOTE = "This step has no price. Add one for the model under Settings, Model prices, or check the cost function in your code. A new price applies to new runs.";

export const LIST_PRICE_NOTE = "Worked out from public list prices. Save your own price under Settings, Model prices.";

/** Error codes the SDKs keep when content capture is off: an HTTP status or a Node-style code such as ECONNRESET. */
const SAFE_ERROR_CODE = /^(?:[1-5]\d\d|[A-Z][A-Z0-9_]{1,40})$/;

/**
 * For a failed step with no error message, the short reason to show instead:
 * the error type plus the safe error code from span metadata, and a note when
 * the SDK left the message out because content capture is off.
 */
export function hiddenErrorReason(span: { errorType?: string; errorMessage?: string; metadata?: string | object | null }): { label: string; note: string } | null {
  if (span.errorMessage) return null;
  const parsed = typeof span.metadata === "string" ? parsePayload(span.metadata) : span.metadata;
  const raw = typeof parsed === "object" && parsed !== null ? (parsed as { errorCode?: unknown }).errorCode : undefined;
  // The Python SDK sends HTTP statuses as integers, the TypeScript SDK as strings.
  const text = typeof raw === "number" && Number.isInteger(raw) ? String(raw) : raw;
  const code = typeof text === "string" && SAFE_ERROR_CODE.test(text) ? text : "";
  return {
    label: [span.errorType || "Error", code].filter(Boolean).join(" "),
    note: contentNotRecorded(parsed as object | null | undefined) ? "Message hidden: content capture is off" : "",
  };
}

const AGENT_NAME_KEYS = ["gen_ai.agent.name", "agent.name", "agentName", "agent_name", "langgraph_node"];

/** The agent or handoff name a span's metadata carries, or "" when it has none. */
function agentNameOf(metadata: string | object | null | undefined) {
  const parsed = typeof metadata === "string" ? parsePayload(metadata) : metadata;
  if (typeof parsed !== "object" || parsed === null) return "";
  const meta = parsed as Record<string, unknown>;
  const nested = typeof meta.agent === "object" && meta.agent !== null ? (meta.agent as { name?: unknown }).name : meta.agent;
  for (const value of [...AGENT_NAME_KEYS.map((key) => meta[key]), nested]) {
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return "";
}

/** Step label with its agent as a prefix, so identical step names from different agents stay distinguishable. */
export function agentPrefixedName(name: string, spanType: string, metadata: string | object | null | undefined) {
  const agent = agentNameOf(metadata);
  if (!agent || stepKind(spanType) === "agent" || name === agent || name.startsWith(`${agent} / `)) return name;
  return `${agent} / ${name}`;
}

export function parsePayload(raw: string | null | undefined): unknown {
  if (raw === null || raw === undefined || raw.trim() === "") return "";
  try {
    const parsed = JSON.parse(raw);
    return typeof parsed === "string" ? tryJson(parsed) : parsed;
  } catch {
    return raw;
  }
}

/**
 * A step's input as a reader expects it. The Python SDK records a function call as the list of its arguments, or as
 * { args, kwargs } when some were named: a lone value comes out of its brackets, and named arguments stand on their own.
 */
export function callInput(value: unknown): unknown {
  if (Array.isArray(value)) return value.length === 1 && typeof value[0] !== "object" ? value[0] : value;
  if (!value || typeof value !== "object" || Object.keys(value).sort().join() !== "args,kwargs") return value;
  const { args, kwargs } = value as { args: unknown; kwargs: unknown };
  return Array.isArray(args) && !args.length && kwargs && typeof kwargs === "object" ? kwargs : value;
}

/** True when text looks like a JSON object or array but does not parse, e.g. truncated tool-call arguments. */
export function isMalformedJson(raw: string | null | undefined): boolean {
  const text = raw?.trim() ?? "";
  if (!text.startsWith("{") && !text.startsWith("[")) return false;
  try { JSON.parse(text); return false; } catch { return true; }
}

function tryJson(value: string): unknown {
  try { return JSON.parse(value); } catch { return value; }
}

/** An image in a message: the Nth attachment the SDK sent, or a remote address the prompt pointed at. */
export type ChatImage = { ref: number } | { url: string };
export type ChatMessage = { role: string; content: string; images?: ChatImage[] };

const IMAGE_REF = /^uncoil-image:(\d{1,3})$/;

function imageFromString(value: unknown): ChatImage | null {
  if (typeof value !== "string") return null;
  const ref = IMAGE_REF.exec(value);
  if (ref) return { ref: Number(ref[1]) };
  return /^https?:\/\/\S+$/i.test(value) ? { url: value } : null;
}

/** The image an image content part stands for, when the SDK left a reference or the part holds a web address; null for anything else. */
function partImage(part: unknown): ChatImage | null {
  if (!part || typeof part !== "object") return null;
  const p = part as { type?: unknown; source?: { type?: unknown; data?: unknown; url?: unknown }; image_url?: unknown; inlineData?: { data?: unknown } };
  if (p.type === "image" && p.source) return imageFromString(p.source.type === "url" ? p.source.url : p.source.data);
  if (p.type === "image_url" || p.type === "input_image") return imageFromString(typeof p.image_url === "object" && p.image_url ? (p.image_url as { url?: unknown }).url : p.image_url);
  if (p.inlineData) return imageFromString(p.inlineData.data);
  return null;
}

export type ImageAttachment = { kind: "image"; mediaType?: string; data?: string; bytes?: number; omitted?: string };

/** The image attachments the SDK stored with a step, in the order the prompt refers to them. Anything unreadable gives an empty list. */
export function parseImageAttachments(value: unknown): ImageAttachment[] {
  let list: unknown = value;
  if (typeof value === "string") {
    try { list = JSON.parse(value); } catch { return []; }
  }
  if (!Array.isArray(list)) return [];
  return list.map((item) => (item && typeof item === "object" && (item as { kind?: unknown }).kind === "image" ? (item as ImageAttachment) : { kind: "image" as const, omitted: "not_an_image" }));
}

const SHOWN_TYPES = /^image\/(png|jpeg|gif|webp)$/i;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

/** A `data:` address the browser can show, or null when the attachment has no usable picture. */
export function imageDataUrl(image: ImageAttachment | undefined): string | null {
  if (!image || typeof image.data !== "string" || !image.mediaType || !SHOWN_TYPES.test(image.mediaType) || !BASE64.test(image.data)) return null;
  return `data:${image.mediaType.toLowerCase()};base64,${image.data}`;
}

/** Why an image has no picture, in words for the viewer. */
export function missingImageNote(image: ImageAttachment | undefined): string {
  const size = image?.bytes ? ` (${Math.max(1, Math.round(image.bytes / 1024))} KB)` : "";
  if (image?.omitted === "too_large") return `Image over the size limit, not sent${size}`;
  if (image?.omitted === "too_many") return `More images than the per-step limit, not sent${size}`;
  if (image?.omitted === "disabled") return `Image capture is off, not sent${size}`;
  return "Image not available";
}

function stringify(value: unknown) {
  return typeof value === "string" ? value : JSON.stringify(value);
}

/** Text of one content part: plain text, an Anthropic tool_use or tool_result block, a Vercel AI SDK tool-call or tool-result part, an "[image]" marker for image parts (their base64 data is not shown), or nothing. */
function partText(part: unknown): string {
  if (!part || typeof part !== "object") return "";
  const p = part as { type?: unknown; text?: unknown; name?: unknown; toolName?: unknown; input?: unknown; output?: { value?: unknown }; content?: unknown; functionCall?: { name?: unknown; args?: unknown }; functionResponse?: { name?: unknown; response?: unknown } };
  if (p.functionCall) return `tool_call ${String(p.functionCall.name ?? "")}(${stringify(p.functionCall.args ?? {})})`;
  if (p.functionResponse) return `tool_result ${String(p.functionResponse.name ?? "")}: ${stringify(p.functionResponse.response ?? "")}`;
  if (p.type === "image" || p.type === "image_url" || p.type === "input_image") return "[image]";
  if (p.type === "tool_use") return `tool_use ${String(p.name ?? "")}(${stringify(p.input ?? {})})`;
  if (p.type === "tool_result") {
    const inner = Array.isArray(p.content) ? p.content.map(partText).filter(Boolean).join("\n") : p.content === undefined || p.content === null ? "" : stringify(p.content);
    return `tool_result: ${inner}`;
  }
  if (p.type === "tool-call") return `tool_call ${String(p.toolName ?? "")}(${stringify(p.input ?? {})})`;
  if (p.type === "tool-result") return `tool_result ${String(p.toolName ?? "")}: ${stringify(p.output?.value ?? p.output ?? "")}`;
  return "text" in p ? String(p.text) : "";
}

function openAiCallText(call: unknown): string {
  const fn = call && typeof call === "object" ? (call as { function?: { name?: unknown; arguments?: unknown } }).function : undefined;
  if (!fn || typeof fn.name !== "string") return "";
  return `tool_call ${fn.name}(${stringify(fn.arguments ?? "")})`;
}

const REPLY_BLOCK_TYPES = new Set(["text", "tool_use", "thinking", "redacted_thinking"]);

/**
 * Model replies are stored as the provider returned them, so they are not message arrays: OpenAI's `choices`
 * (bare, or inside the full response) wrap each message, and Anthropic's reply is a bare list of content blocks
 * or one object with a role. This lifts those shapes to messages; anything else comes back unchanged. A bare list
 * of content blocks is only a reply for a model call (`asReply`): on a tool step it is a tool result, and it is
 * left alone when it holds no visible text (for example only thinking blocks).
 */
function replyMessages(value: unknown, asReply: boolean): unknown {
  const choices = Array.isArray(value) ? value : value && typeof value === "object" ? (value as { choices?: unknown }).choices : null;
  if (Array.isArray(choices) && choices.length && choices.every((choice) => choice && typeof choice === "object" && typeof (choice as { message?: { role?: unknown } }).message?.role === "string")) {
    return choices.map((choice) => (choice as { message: unknown }).message);
  }
  if (asReply && Array.isArray(value) && value.length && value.every((block) => block && typeof block === "object" && !("role" in block) && REPLY_BLOCK_TYPES.has(String((block as { type?: unknown }).type))) && value.some((block) => partText(block))) {
    return [{ role: "assistant", content: value }];
  }
  if (value && typeof value === "object" && !Array.isArray(value) && (value as { role?: unknown }).role === "assistant" && Array.isArray((value as { content?: unknown }).content) && !("messages" in value)) {
    return [value];
  }
  return value;
}

/** What a message without `content` holds: its `text`, or its other fields, so a home-made message shape never shows as an empty box. */
function ownFields(message: object): string {
  const { text, ...rest } = Object.fromEntries(Object.entries(message).filter(([key, value]) => !["role", "content", "id"].includes(key) && value !== null && value !== "" && !(Array.isArray(value) && !value.length)));
  const others = Object.keys(rest).length ? JSON.stringify(rest, null, 2) : "";
  return [text === undefined ? "" : stringify(text), others].filter(Boolean).join("\n");
}

/** Recognises OpenAI/Anthropic-style message arrays (also nested under `messages`, or `prompt` as the Vercel AI SDK does), model replies and Gemini `contents` with `parts`. */
export function chatMessages(input: unknown, options?: { reply?: boolean }): ChatMessage[] | null {
  const value = replyMessages(input, options?.reply === true);
  const list = Array.isArray(value) ? value : value && typeof value === "object" && Array.isArray((value as { messages?: unknown }).messages) ? (value as { messages: unknown[] }).messages
    : value && typeof value === "object" && Array.isArray((value as { contents?: unknown }).contents) ? (value as { contents: unknown[] }).contents
    : value && typeof value === "object" && Array.isArray((value as { prompt?: unknown }).prompt) ? (value as { prompt: unknown[] }).prompt : null;
  if (!list || !list.length) return null;
  const messages: ChatMessage[] = [];
  for (const item of list) {
    if (!item || typeof item !== "object") return null;
    const parts = (item as { parts?: unknown }).parts;
    const role = (item as { role?: unknown }).role ?? (Array.isArray(parts) ? "user" : undefined);
    if (typeof role !== "string") return null;
    const content = (item as { content?: unknown }).content ?? parts;
    const images: ChatImage[] = [];
    const base = typeof content === "string" ? content
      : Array.isArray(content) ? content.map((part) => { const image = partImage(part); if (image) { images.push(image); return ""; } return partText(part); }).filter(Boolean).join("\n")
      : content === undefined || content === null ? "" : JSON.stringify(content, null, 2);
    const calls = (item as { tool_calls?: unknown }).tool_calls;
    const callText = Array.isArray(calls) ? calls.map(openAiCallText).filter(Boolean).join("\n") : "";
    const text = [base, callText].filter(Boolean).join("\n") || (content === undefined || content === null ? ownFields(item) : "");
    messages.push(images.length ? { role, content: text, images } : { role, content: text });
  }
  return messages;
}

/** How many leading messages of `current` repeat `previous` exactly; always leaves at least one message to show, and 0 for fewer than two. */
export function unchangedPrefix(previous: ChatMessage[] | null, current: ChatMessage[]): number {
  if (!previous) return 0;
  const limit = Math.min(previous.length, current.length - 1);
  let count = 0;
  while (count < limit && previous[count].role === current[count].role && previous[count].content === current[count].content && !previous[count].images && !current[count].images) count++;
  return count >= 2 ? count : 0;
}

/** SDK and OpenTelemetry names for the same kinds of step, mapped to the names the views colour and filter by. */
export const TYPE_ALIASES: Record<string, string> = {
  llm_call: "llm", generation: "llm", chat: "llm", tool_call: "tool", function: "tool", run_end: "agent", decision: "agent", chain: "agent",
};

export function stepKind(type: string) {
  const lower = (type || "").toLowerCase();
  return TYPE_ALIASES[lower] ?? lower;
}

export type ProblemReason = "error" | "empty-output" | "invalid-json" | "error-result";

type ProblemInput = { parentSpanId?: string; spanId: string; spanType: string; createdAt: string; toolName?: string; errorType?: string; output?: string; metadata?: string };

/** True for a result that is itself an error, such as {"error":"not found"}, "Error: denied" or a proxy's error page. */
function isErrorResult(output: string): boolean {
  // Error pages are titled like "502 Bad Gateway". An article titled "404 ways to cook" is not one.
  const title = output.startsWith("<") ? /<title>\s*[45]\d\d ([\w -]{1,60})<\/title>/.exec(output)?.[1] : undefined;
  if (title?.trim().split(/ +/).every((word) => /^[A-Z]/.test(word))) return true;
  if (/^(?:\w*Error|Exception|Traceback \(most recent call last\)): ?\S?/.test(output)) return true;
  if (/^Error (?:executing|calling|running|invoking|reading|writing|opening)\b[^\n:]{0,100}: /.test(output)) return true;
  const value = output.startsWith("{") ? parsePayload(output) : null;
  if (!value || typeof value !== "object") return false;
  const { error, status, success, failure_reason: reason } = value as Record<string, unknown>;
  const saysError = (text: unknown) => typeof text === "string" && !/^(?:none|no errors?|ok|null|false|n\/a)?$/i.test(text.trim());
  return success === false || saysError(reason) || saysError(error) || (!!error && typeof error === "object" && Object.keys(error).length > 0) || (typeof status === "string" && status.toLowerCase() === "error");
}

/** True for text that was meant as JSON. A list tag such as "[1] Paris", a Python dict and one JSON object per line are not. */
function isBrokenJson(output: string): boolean {
  // A mask in place of the digits of a number, such as 0.[redacted], was put there by the SDK.
  // A list of numbers only counts when it stops halfway: "[1, 2] are cited" is text.
  const isCutNumbers = /^(?:\[\s*)+-?\d+(?:\.\d+)?\s*,[\d\s.,eE+[\]-]*$/.test(output) && !output.endsWith("]");
  if ((!isCutNumbers && !/^(?:[[{]\s*)+"/.test(output)) || /\d\.\[redacted/i.test(output)) return false;
  if (!isMalformedJson(output)) return false;
  const lines = output.split("\n").filter((line) => line.trim());
  return lines.length < 2 || lines.some(isMalformedJson);
}

/** Steps that never have a result: a hand-over to another agent, and a tool that runs in the visitor's browser. */
const NO_RESULT_STEP = /^(?:handoff|client_tool): /;

function problemReason(span: ProblemInput): ProblemReason | null {
  if (span.spanType === "error" || span.errorType) return "error";
  const kind = stepKind(span.spanType);
  if (kind !== "tool" && kind !== "retrieval") return null;
  if (contentNotRecorded(span.metadata)) return null;
  const output = (span.output ?? "").trim();
  if (output === "" || output === "null" || output === "{}" || output === "[]") return NO_RESULT_STEP.test(span.toolName ?? "") ? null : "empty-output";
  if (isBrokenJson(output)) return "invalid-json";
  return isErrorResult(output) ? "error-result" : null;
}

/** Earliest step that raised an error or returned an empty or malformed result, for runs that went wrong without a crash. */
export function firstProblemSpan(spans: ProblemInput[]): { spanId: string; reason: ProblemReason } | null {
  const failures = failedStepIds(spans);
  let best: { spanId: string; reason: ProblemReason; at: number } | null = null;
  for (const span of spans) {
    const reason = problemReason(span);
    if (!reason || (reason === "error" && !failures.has(span.spanId))) continue;
    const at = parseTime(span.createdAt);
    if (!best || at < best.at) best = { spanId: span.spanId, reason, at };
  }
  return best ? { spanId: best.spanId, reason: best.reason } : null;
}

/** Accessible name for a trace row: its name (or short run id), whether it is running or failed, and when it started. */
export function traceRowLabel(row: { traceName: string; runId: string; errorCount: number; startedAt: string; recovered?: number | boolean | string; running?: number | boolean | string; unfinished?: number | boolean | string }, failedCheck?: string) {
  const status = runRunning(row) ? Number(row.errorCount) > 0 ? "running with failed steps" : "running"
    : runRecovered(row) ? "finished with failed steps" : Number(row.errorCount) > 0 ? "failed" : runUnfinished(row) ? "not finished" : "succeeded";
  const outcome = failedCheck ? `${status === "succeeded" ? "completed" : status}, failed check ${failedCheck}` : status;
  return `${row.traceName || row.runId.slice(0, 12)}, ${outcome}, ${formatTime(row.startedAt)}`;
}


export type EmptyTraces = { kind: "setup" } | { kind: "filtered" } | { kind: "range"; title: string };

/**
 * Picks the empty state for a trace list with no rows. The setup guide only shows when the
 * widest range (90 days) is empty, so a quiet short range never looks like a project with no data.
 */
export function emptyTracesState({ filtered, range, rangeLabel, custom }: { filtered: boolean; range?: string; rangeLabel?: string; custom: boolean }): EmptyTraces {
  if (filtered) return { kind: "filtered" };
  if (custom || !rangeLabel) return { kind: "range", title: "No traces in this time window" };
  if (range === "90d") return { kind: "setup" };
  return { kind: "range", title: `No traces in the ${rangeLabel.toLowerCase()}` };
}

// The lookbehind starts each try at the beginning of a run of address characters, so a long run with no "@"
// (base64, hashes, padded text) is scanned once instead of once per character.
const EMAIL = /(?<![A-Z0-9._%+-])[A-Z0-9._%+-]+@[A-Z0-9-]+(?:\.[A-Z0-9-]+)*\.[A-Z]{2,}/i;
const CARD = /\b\d{4}[ -]?\d{4}[ -]?\d{4}[ -]?\d{4}\b/g;

function luhnValid(digits: string): boolean {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) { d *= 2; if (d > 9) d -= 9; }
    sum += d;
  }
  return sum % 10 === 0;
}

/** Conservative check for personal data in a payload: email addresses and 16-digit card numbers that pass the Luhn check. */
export function detectPersonalData(raw: string | null | undefined): string[] {
  if (!raw) return [];
  const found: string[] = [];
  if (raw.includes("@") && EMAIL.test(raw)) found.push("email");
  if ((raw.match(CARD) ?? []).some((match) => luhnValid(match.replace(/\D/g, "")))) found.push("card number");
  return found;
}

/** Rough size of the tool definitions sent with a step (about four characters per token), or null when the input carries none. */
export function toolSchemaEstimate(raw: string | null | undefined): { count: number; tokens: number } | null {
  const parsed = parsePayload(raw);
  const tools = typeof parsed === "object" && parsed !== null ? (parsed as { tools?: unknown }).tools : undefined;
  if (!Array.isArray(tools) || tools.length === 0) return null;
  return { count: tools.length, tokens: Math.ceil(JSON.stringify(tools).length / 4) };
}

export type ArgKeyDrift = { added: string[]; missing: string[] };

/**
 * Flags tool calls whose top-level argument keys differ from the same tool's previous calls (up to 20).
 * `added` are keys never seen before; `missing` are keys every previous call had. Calls are in run order;
 * the first call of a tool, and inputs that are not JSON objects, are never flagged.
 */
export function argKeyDrift(calls: Array<{ spanId: string; toolName?: string; input?: string }>): Map<string, ArgKeyDrift> {
  const history = new Map<string, string[][]>();
  const result = new Map<string, ArgKeyDrift>();
  for (const call of calls) {
    if (!call.toolName) continue;
    const parsed = parsePayload(call.input);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) continue;
    const keys = Object.keys(parsed);
    const previous = (history.get(call.toolName) ?? []).slice(-20);
    if (previous.length) {
      const seen = new Set(previous.flat());
      const added = keys.filter((key) => !seen.has(key));
      const missing = [...seen].filter((key) => !keys.includes(key) && previous.every((p) => p.includes(key)));
      if (added.length || missing.length) result.set(call.spanId, { added, missing });
    }
    history.set(call.toolName, [...previous, keys]);
  }
  return result;
}

/** Why a model call stopped, from SDK metadata (`finishReason`) or the OTel attribute `gen_ai.response.finish_reasons`; cutOff is true when the reply hit the token limit. */
export function finishReason(metadata: string | object | null | undefined): { reason: string; cutOff: boolean } | null {
  const parsed = typeof metadata === "string" ? parsePayload(metadata) : metadata;
  if (typeof parsed !== "object" || parsed === null) return null;
  const record = parsed as Record<string, unknown>;
  let value = record.finishReason ?? record["gen_ai.response.finish_reasons"];
  if (typeof value === "string" && value.trim().startsWith("[")) value = tryJson(value);
  if (Array.isArray(value)) value = value[0];
  if (typeof value === "object" && value !== null) value = (value as { stringValue?: unknown }).stringValue;
  if (typeof value !== "string" || !value.trim()) return null;
  const reason = value.trim();
  return { reason, cutOff: reason === "length" || reason === "max_tokens" };
}

/** Team link to a run, and to one of its steps: the current address with the trace (and step) query params set. */
export function traceLinkUrl(href: string, runId: string, stepId?: string | null) {
  const url = new URL(href);
  url.searchParams.set("trace", runId);
  if (stepId) url.searchParams.set("step", stepId); else url.searchParams.delete("step");
  return url.toString();
}

/**
 * Address handed to a coding agent: the project's tracing path plus the trace and step, nothing else.
 * Filters, search text, fragments and credentials in the current address stay out of prompts and editor links.
 */
export function editorRunUrl(href: string, runId: string, stepId?: string | null) {
  const current = new URL(href);
  const url = new URL(`${current.origin}${current.pathname}`);
  url.searchParams.set("trace", runId);
  if (stepId) url.searchParams.set("step", stepId);
  return url.toString();
}

type JsonSpan = { createdAt: string; input?: string; output?: string; metadata?: string };

/**
 * Pretty JSON of a whole trace: the run summary and its spans in start order, with payloads parsed. The list's
 * shortened input and output are left out, because the spans hold the full text.
 */
export function traceJson<T extends JsonSpan>(runId: string, summary: object | null | undefined, spans: T[]) {
  const ordered = [...spans].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt) || 0);
  return JSON.stringify({
    runId, summary: summary ? { ...summary, inputPreview: undefined, outputPreview: undefined } : null,
    spans: ordered.map((span) => ({ ...span, input: parsePayload(span.input), output: parsePayload(span.output), metadata: parsePayload(span.metadata) })),
  }, null, 2);
}

/** ClickHouse returns the trace row's recovered flag as 0/1; the demo data leaves it out. */
export function runRecovered(row: { recovered?: number | boolean | string }) {
  return Number(row.recovered) > 0 || row.recovered === true;
}

/** The trace row's running flag: the run has not ended and was heard from in the last five minutes. */
export function runRunning(row: { running?: number | boolean | string }) {
  return Number(row.running) > 0 || row.running === true;
}

/** The trace row's unfinished flag: the run went quiet with a step still open, as when the agent hung and was killed. */
export function runUnfinished(row: { unfinished?: number | boolean | string }) {
  return Number(row.unfinished) > 0 || row.unfinished === true;
}

/**
 * The step a killed run was stuck in: the innermost one that never finished. A run opened by its link has no row to
 * read the state from, so there it is any open step of a run that has not ended.
 */
export function hungStepId(spans: Array<{ spanId: string; spanType: string; createdAt: string }>, row?: { unfinished?: number | boolean | string } | null) {
  if (row ? !runUnfinished(row) : spans.some((span) => span.spanType === "run_end")) return undefined;
  return spans.filter((span) => span.spanType === "unfinished").sort((a, b) => a.createdAt.localeCompare(b.createdAt)).at(-1)?.spanId;
}

/** A run that ended failed: it has errors, is not still going and did not get past them. Runs without the flags count as failed. */
export function runEndedFailed(row: { errorCount: number | string; recovered?: number | boolean | string; running?: number | boolean | string }) {
  return Number(row.errorCount) > 0 && !runRecovered(row) && !runRunning(row);
}

/** The run a compare view opens as the bad one (the first that ended failed) and the one it sets against it (the first without errors, else any other). */
export function comparePair<T extends { runId: string; errorCount: number | string; recovered?: number | boolean | string; running?: number | boolean | string }>(runs: T[]) {
  const bad = runs.find(runEndedFailed) ?? runs[0]!;
  const good = runs.find((run) => Number(run.errorCount) === 0 && run.runId !== bad.runId) ?? runs.find((run) => run.runId !== bad.runId)!;
  return { bad, good };
}

export { errorRateShare };

/** The error-rate tile counts runs that ended failed; the hint counts runs that finished although a step failed apart, as partly failed. */
export function errorRateHint(stats: { errors: number; recovered?: number }) {
  const failed = `${compactNumber(stats.errors)} failed`;
  if (!stats.recovered) return failed;
  const partly = `${compactNumber(stats.recovered)} partly`;
  return stats.errors ? `${failed} · ${partly}` : `${partly} failed`;
}

const TYPED_RANGE_UNITS: Record<string, number> = { m: 60_000, h: 3_600_000, d: 86_400_000, w: 604_800_000 };

/** Reads "45m", "2h", "3d" or "2w" as a duration in milliseconds, capped at `maxMs`. Returns null for anything else. */
export function parseTypedRange(input: string, maxMs: number): number | null {
  const match = /^(\d{1,9})([mhdw])$/.exec(input.trim().toLowerCase());
  if (!match) return null;
  const ms = Number(match[1]) * TYPED_RANGE_UNITS[match[2]];
  return ms > 0 ? Math.min(ms, maxMs) : null;
}

/**
 * Filters the tracing page starts with. After a client-side link from another page the browser address still
 * shows that page while this page first renders, so the filters the server received are used; once the
 * address is a tracing address it is authoritative.
 */
export function startingQuery(pathname: string, urlQuery: Record<string, string>, initialQuery: Record<string, string>) {
  return /\/tracing(\/|$)/.test(pathname) ? urlQuery : initialQuery;
}

/** True when a failed step returned nothing, or only the error that is already shown above. */
export function outputRepeatsError(span: { output?: string; errorType?: string; errorMessage?: string }) {
  const parsed = parsePayload(span.output);
  const fields = parsed && typeof parsed === "object" ? Object.values(parsed) : [parsed];
  const known = new Set([span.errorType, span.errorMessage, `${span.errorType}: ${span.errorMessage}`].map((text) => text?.trim()));
  return fields.every((value) => value === null || value === undefined || value === "" || value === false || (typeof value === "string" && known.has(value.trim())));
}
