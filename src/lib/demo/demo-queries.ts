import { previewText } from "@/components/dashboard/tracing/format";
import { findUnhappySignals } from "@/lib/unhappy-user";
import { groupReleases } from "@/lib/error-group-release";
import { FACET_KEYS, PATH_LIMIT, PATH_MAX_STEPS, TOPIC_TRACE_LIMIT, VERSION_AGENT_LIMIT, VERSION_LIMIT, VERSION_MIN_SHARE, type AgentPath, type AgentVersions, activityTimeZone, type ActivityDay, type ErrorGroup, type FacetCounts, type FacetKey, type HistogramBucket, type TraceListFilters, type TraceStats } from "@/lib/tinybird";
import { groupTraceTopics, mergeTopicsByName } from "@/lib/trace-topics";
import { readableError } from "@/lib/readable-error";
import { flowGraph, flowPairId, type FlowStep } from "@/lib/trace-flow";
import { stepKind } from "@/components/dashboard/tracing/format";
import { validTraceSort } from "@/lib/trace-sort";
import type { GroupFilters, GroupKind } from "@/lib/group-filters";
import type { GroupRow, GroupStats } from "@/lib/tinybird-groups";
import { DEMO_CLASSIFY_PROMPT, DEMO_FALLBACK_PROMPT, DEMO_TRIAGE_MODEL, demoGroupId, demoIncidents, demoPromptVersion, demoRunFailed, demoRuns, demoSteps, demoSupportPrompt, type DemoRun } from "./demo-project";
import { DEMO_RETRY_RUN_ID } from "./retry-run";
import { agentRows, agentTableRange } from "@/lib/agent-table";
import { dailyFailureDigest, dailyWindows, summarizeDay } from "@/lib/daily-failures";

/** In-memory twins of the analytics queries behind the Tracing page, run over the demo project's runs. */

const stamp = (ms: number) => new Date(ms).toISOString().slice(0, 19).replace("T", " ");

function facetValues(run: DemoRun, key: FacetKey): string[] {
  switch (key) {
    case "traceName": return [run.traceName];
    case "spanType": return run.spanTypes;
    case "toolName": return run.tools;
    case "modelId": return run.models;
    case "errorType": return run.errors.map((error) => error.type);
    case "environment": return [run.environment];
    case "release": return [run.release];
    case "endUserId": return [run.endUserId];
    case "sessionId": return [run.sessionId];
    case "tag": return run.tags;
  }
}

const tokens = (run: DemoRun) => run.inputTokens + run.outputTokens;

function flowSteps(run: DemoRun): FlowStep[] {
  return demoSteps(run).map((span) => ({
    id: span.spanId, parentSpanId: span.parentSpanId, type: span.spanType, name: span.toolName || span.modelId || span.traceName,
    latencyMs: span.latencyMs, costUsd: span.costUsd, startedAt: span.startMs, failed: Boolean(span.errorType),
  }));
}

/** Runs matching every filter. `ownFacet` leaves one facet out, which is how facet counts are worked out. */
export function demoFilter(filters: TraceListFilters, ownFacet?: FacetKey, nowMs = Date.now()): DemoRun[] {
  const query = filters.query?.toLowerCase();
  const inRange = demoRuns(nowMs).filter((run) => run.startMs >= filters.fromMs && run.startMs <= filters.toMs);
  let runs = inRange;
  for (const key of FACET_KEYS) {
    const wanted = filters.facets?.[key];
    if (key !== ownFacet && wanted?.length) runs = runs.filter((run) => facetValues(run, key).some((value) => wanted.includes(value)));
    const unwanted = filters.excludeFacets?.[key];
    if (unwanted?.length) runs = runs.filter((run) => !facetValues(run, key).some((value) => unwanted.includes(value)));
  }
  if (query) runs = runs.filter((run) => run.runId.toLowerCase().includes(query) || run.traceName.toLowerCase().includes(query) || run.input.toLowerCase().includes(query) || run.output.toLowerCase().includes(query));
  if (filters.errorGroup) runs = runs.filter((run) => run.errors.some((error) => demoGroupId(error.tool, error.type, error.message) === filters.errorGroup));
  if (filters.node && !["__start__", "__end__"].includes(filters.node)) runs = runs.filter((run) => run.nodeKeys.includes(filters.node!));
  if (filters.edge) {
    const wanted = flowPairId(filters.edge.from, filters.edge.to);
    runs = runs.slice(-4000).filter((run) => flowGraph(flowSteps(run), false).edges.some((edge) => flowPairId(edge.source, edge.target) === wanted));
  }
  if (filters.path) runs = runs.filter((run) => demoRunPath(run).id === filters.path);
  if (filters.version) {
    const { runVersion } = demoVersionRuns(inRange);
    runs = runs.filter((run) => runVersion.get(run.runId)?.id === filters.version);
  }
  if (filters.status === "error" || filters.failedOnly) runs = runs.filter(demoRunFailed);
  if (filters.status === "healthy") runs = runs.filter((run) => run.errorCount === 0);
  if (filters.minLatencyMs !== undefined) runs = runs.filter((run) => run.durationMs >= filters.minLatencyMs!);
  if (filters.maxLatencyMs !== undefined) runs = runs.filter((run) => run.durationMs <= filters.maxLatencyMs!);
  if (filters.minCostUsd !== undefined) runs = runs.filter((run) => run.totalCostUsd >= filters.minCostUsd!);
  if (filters.maxCostUsd !== undefined) runs = runs.filter((run) => run.totalCostUsd <= filters.maxCostUsd!);
  if (filters.minTokens !== undefined) runs = runs.filter((run) => tokens(run) >= filters.minTokens!);
  if (filters.maxTokens !== undefined) runs = runs.filter((run) => tokens(run) <= filters.maxTokens!);
  if (filters.topic) {
    // Same grouping as the Topics page (including tiles merged by name), so a tile opens exactly its own runs.
    const members = new Set(demoTopics(runs).topics.find((topic) => topic.id === filters.topic)?.runIds);
    runs = runs.filter((run) => members.has(run.runId));
  }
  return runs;
}

const NUMERIC_EXTRAS = ["llmCalls", "toolCalls", "slowestStepMs", "avgStepMs", "ttftMs", "retries", "timeouts"] as const;
const TEXT_EXTRAS = ["firstErrorType", "firstErrorMessage"] as const;

function sortValue(run: DemoRun, sort: string): number | string {
  switch (sort) {
    case "lastSeen": return run.startMs + run.durationMs;
    case "status": return demoRunFailed(run) ? 1 : 0;
    case "name": return run.traceName;
    case "traceId": return run.runId;
    case "input": return run.input.toLowerCase();
    case "output": return run.output.toLowerCase();
    case "latency": return run.durationMs;
    case "steps": return run.spanCount;
    case "cost": return run.totalCostUsd;
    case "tokens": return tokens(run);
    case "inputTokens": return run.inputTokens;
    case "outputTokens": return run.outputTokens;
    case "model": return run.modelId;
    case "user": return run.endUserId;
    case "session": return run.sessionId;
    case "environment": return run.environment;
    case "release": return run.release;
    case "tags": return [...run.tags].sort().join(", ");
    case "errors": return run.errorCount;
    case "tools": return run.tools.join(", ");
    case "models": return run.models.join(", ");
    case "rootType": return "agent";
    default:
      if (sort.startsWith("meta:")) return run.meta[sort.slice(5)] ?? "";
      if ((NUMERIC_EXTRAS as readonly string[]).includes(sort)) return Number(run[sort as (typeof NUMERIC_EXTRAS)[number]]);
      if ((TEXT_EXTRAS as readonly string[]).includes(sort)) return String(run[sort as (typeof TEXT_EXTRAS)[number]]);
      return run.startMs;
  }
}

export function demoList(runs: DemoRun[], filters: TraceListFilters, options: { extras?: string[]; meta?: string[] } = {}) {
  const pageSize = Math.min(Math.max(Math.floor(filters.pageSize ?? 50), 10), 200);
  const page = Math.max(Math.floor(filters.page ?? 0), 0);
  const sort = validTraceSort(filters.sort);
  const direction = filters.direction === "asc" ? 1 : -1;
  const sorted = [...runs].sort((a, b) => {
    const left = sortValue(a, sort), right = sortValue(b, sort);
    const order = typeof left === "number" && typeof right === "number" ? left - right : String(left).localeCompare(String(right));
    return order * direction || a.runId.localeCompare(b.runId);
  });
  const rows = sorted.slice(page * pageSize, page * pageSize + pageSize).map((run) => {
    const row: Record<string, unknown> = {
      runId: run.runId, traceName: run.traceName, startedAt: stamp(run.startMs), lastSeenAt: stamp(run.startMs + run.durationMs), durationMs: run.durationMs,
      spanCount: run.spanCount, errorCount: run.errorCount, recovered: run.recovered ? 1 : 0, totalCostUsd: run.totalCostUsd, inputTokens: run.inputTokens, outputTokens: run.outputTokens,
      modelId: run.modelId, endUserId: run.endUserId, sessionId: run.sessionId, environment: run.environment, release: run.release, tags: run.tags,
      inputPreview: run.input.slice(0, 280), outputPreview: run.output.slice(0, 280),
    };
    for (const id of options.extras ?? []) {
      if ((NUMERIC_EXTRAS as readonly string[]).includes(id)) {
        row[id] = Number(run[id as (typeof NUMERIC_EXTRAS)[number]]);
        if (id === "slowestStepMs") row.slowestStepName = run.slowestStepName;
      }
      else if (id === "firstErrorType") row[id] = run.firstErrorType;
      else if (id === "firstErrorMessage") row[id] = run.firstErrorMessage;
      else if (id === "tools") row[id] = run.tools.join(", ");
      else if (id === "models") row[id] = run.models.join(", ");
      else if (id === "rootType") row[id] = "agent";
    }
    if (options.meta?.length) row.meta = Object.fromEntries(options.meta.map((key) => [key, run.meta[key] ?? ""]));
    return row;
  });
  return { rows, total: runs.length, page, pageSize };
}

function percentile(values: number[], level: number) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * level))]!;
}

export function demoHistogram(runs: DemoRun[], filters: TraceListFilters) {
  const spanSeconds = Math.max(60, Math.floor((filters.toMs - filters.fromMs) / 1000));
  const bucketSeconds = [60, 300, 900, 1800, 3600, 7200, 10800, 21600, 43200, 86400].find((size) => spanSeconds / size <= 120) ?? 86400;
  const size = bucketSeconds * 1000;
  const groups = new Map<number, DemoRun[]>();
  for (const run of runs) {
    const key = Math.floor(run.startMs / size) * size;
    const list = groups.get(key) ?? [];
    list.push(run);
    groups.set(key, list);
  }
  const buckets = [...groups.entries()].sort((a, b) => a[0] - b[0]).map(([key, list]): HistogramBucket => ({
    bucket: stamp(key), traces: list.length, errors: list.filter(demoRunFailed).length,
    costUsd: list.reduce((sum, run) => sum + run.totalCostUsd, 0), tokens: list.reduce((sum, run) => sum + tokens(run), 0),
    p50DurationMs: percentile(list.map((run) => run.durationMs), 0.5), p95DurationMs: percentile(list.map((run) => run.durationMs), 0.95),
  }));
  return { bucketSeconds, buckets };
}

export function demoStats(runs: DemoRun[]): TraceStats {
  const durations = runs.map((run) => run.durationMs);
  return {
    traces: runs.length, recovered: runs.filter((run) => run.recovered).length, runningTraces: 0, errors: runs.filter(demoRunFailed).length, p50DurationMs: percentile(durations, 0.5), p95DurationMs: percentile(durations, 0.95), p99DurationMs: percentile(durations, 0.99),
    totalCostUsd: runs.reduce((sum, run) => sum + run.totalCostUsd, 0), inputTokens: runs.reduce((sum, run) => sum + run.inputTokens, 0), outputTokens: runs.reduce((sum, run) => sum + run.outputTokens, 0),
  };
}

export function demoFacets(filters: TraceListFilters, nowMs = Date.now()): FacetCounts {
  const out: FacetCounts = {};
  const filtered = demoFilter(filters, undefined, nowMs);
  for (const key of FACET_KEYS) {
    const counts = new Map<string, number>();
    const runs = filters.facets?.[key]?.length ? demoFilter(filters, key, nowMs) : filtered;
    for (const run of runs) for (const value of new Set(facetValues(run, key))) if (value) counts.set(value, (counts.get(value) ?? 0) + 1);
    const list = [...counts.entries()].map(([value, traces]) => ({ value, traces })).sort((a, b) => b.traces - a.traces || a.value.localeCompare(b.value)).slice(0, 100);
    if (list.length) out[key] = list;
  }
  return out;
}

export function demoErrorGroups(runs: DemoRun[]) {
  const groups = new Map<string, ErrorGroup & { runs: Set<string>; recovered: Set<string>; people: Set<string>; sightings: Array<{ release: string; at: string }> }>();
  for (const run of runs) {
    for (const error of run.errors) {
      const id = demoGroupId(error.tool, error.type, error.message);
      const group = groups.get(id) ?? { id, tool: error.tool, errorType: error.type, message: readableError(error.sample) || error.message, sample: error.sample, count: 0, traces: 0, firstSeen: stamp(run.startMs), lastSeen: stamp(run.startMs), users: 0, sampleRunId: run.runId, runs: new Set<string>(), recovered: new Set<string>(), people: new Set<string>(), sightings: [] };
      group.count++;
      group.sightings.push({ release: run.release, at: stamp(run.startMs) });
      group.runs.add(run.runId);
      if (run.recovered) group.recovered.add(run.runId);
      if (run.endUserId) group.people.add(run.endUserId);
      if (stamp(run.startMs) < group.firstSeen) group.firstSeen = stamp(run.startMs);
      if (stamp(run.startMs) > group.lastSeen) { group.lastSeen = stamp(run.startMs); group.sampleRunId = run.runId; }
      groups.set(id, group);
    }
  }
  const sorted = [...groups.values()].map(({ runs: set, recovered, people, sightings, ...group }) => ({ ...group, ...groupReleases(sightings), traces: set.size, recoveredTraces: recovered.size, users: people.size })).sort((a, b) => b.count - a.count || b.traces - a.traces || a.id.localeCompare(b.id));
  return { total: sorted.length, groups: sorted.slice(0, 20) };
}

/** A demo run's path, by the same rules as the analytics query: start order (same second by name), repeats folded, root left out. */
function buildPath(run: DemoRun) {
  const steps = flowSteps(run).map((step) => ({ second: Math.floor(step.startedAt / 1000), key: `${stepKind(step.type)}:${step.name}`, root: !step.parentSpanId }))
    .sort((a, b) => a.second - b.second || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  const kept = steps.some((step) => !step.root) ? steps.filter((step) => !step.root) : steps;
  const full = kept.map((step) => step.key).filter((key, index, keys) => index === 0 || key !== keys[index - 1]);
  const path = full.slice(0, PATH_MAX_STEPS);
  return { id: demoGroupId(run.traceName, "path", path.join("\n")), path, truncated: full.length > PATH_MAX_STEPS };
}

// Keep only derived paths while their immutable runs are in the demo history.
const pathCache = new WeakMap<DemoRun, ReturnType<typeof buildPath>>();
function demoRunPath(run: DemoRun) {
  const cached = pathCache.get(run);
  if (cached) return cached;
  const path = buildPath(run);
  pathCache.set(run, path);
  return path;
}

/** The most common paths through the demo runs, like `traceAgentPaths`. */
export function demoPaths(runs: DemoRun[]) {
  const groups = new Map<string, { path: ReturnType<typeof demoRunPath>; runs: DemoRun[] }>();
  for (const run of runs) {
    const path = demoRunPath(run);
    if (!path.path.length) continue;
    const group = groups.get(path.id) ?? { path, runs: [] };
    group.runs.push(run); groups.set(path.id, group);
  }
  const counted = [...groups.values()].reduce((sum, group) => sum + group.runs.length, 0);
  const paths = [...groups.values()].sort((a, b) => b.runs.length - a.runs.length || (a.path.id < b.path.id ? -1 : 1)).slice(0, PATH_LIMIT).map(({ path, runs: members }): AgentPath => {
    const durations = members.map((run) => run.durationMs), cost = members.reduce((sum, run) => sum + run.totalCostUsd, 0);
    const newest = members.reduce((best, run) => run.startMs > best.startMs ? run : best);
    return {
      id: path.id, agent: newest.traceName, steps: path.path, truncated: path.truncated, runs: members.length, share: members.length / counted,
      successRate: members.filter((run) => !demoRunFailed(run)).length / members.length, p50DurationMs: percentile(durations, 0.5), p95DurationMs: percentile(durations, 0.95),
      avgCostUsd: cost / members.length, totalCostUsd: cost, sampleRunId: newest.runId,
    };
  });
  return { totalPaths: groups.size, totalRuns: counted, paths };
}

/** The prompts a demo run's model steps were given (cached per run, since a run never changes), with their step, by the same rules the run was built with. */
const promptCache = new WeakMap<DemoRun, ReturnType<typeof runPrompts>>();
function demoRunPrompts(run: DemoRun) {
  const cached = promptCache.get(run);
  if (cached) return cached;
  const prompts = runPrompts(run);
  promptCache.set(run, prompts);
  return prompts;
}
function runPrompts(run: DemoRun) {
  const steps = demoSteps(run).filter((span) => span.parentSpanId);
  if (run.runId === DEMO_RETRY_RUN_ID) {
    return steps.filter((span) => span.modelId).map((span) => {
      const text = (JSON.parse(span.input) as Array<{ content: string }>)[0]!.content;
      return { id: demoGroupId(run.traceName, "prompt", text), step: span.modelId, preview: text.slice(0, 240) };
    });
  }
  return steps.flatMap((span, index) => {
    if (span.spanType !== "llm") return [];
    const text = index === 0 && span.modelId === DEMO_TRIAGE_MODEL ? DEMO_CLASSIFY_PROMPT
      : steps.slice(0, index).some((earlier) => earlier.errorType) ? DEMO_FALLBACK_PROMPT : demoSupportPrompt(demoPromptVersion(run));
    return [{ id: demoGroupId(run.traceName, "prompt", text), step: span.modelId, preview: text.slice(0, 240) }];
  });
}

/**
 * Each agent's version starts and every run's version, like `versionRunsSql`: worked out from the runs in the time
 * range (before other filters), with the same rule for which new prompts count as a change.
 */
function demoVersionRuns(rangeRuns: DemoRun[]) {
  type Seen = { agent: string; id: string; step: string; preview: string; firstSeen: number; runs: number };
  const prompts = new Map<string, Seen>(), stepStarts = new Map<string, number[]>(), agentFirst = new Map<string, number>();
  for (const run of rangeRuns) {
    const used = demoRunPrompts(run);
    if (!used.length) continue;
    agentFirst.set(run.traceName, Math.min(agentFirst.get(run.traceName) ?? Infinity, run.startMs));
    for (const step of new Set(used.map((prompt) => prompt.step))) {
      const key = `${run.traceName}\n${step}`;
      const times = stepStarts.get(key) ?? [];
      times.push(run.startMs);
      stepStarts.set(key, times);
    }
    for (const prompt of new Map(used.map((item) => [`${item.id}\n${item.step}`, item])).values()) {
      const key = `${run.traceName}\n${prompt.id}\n${prompt.step}`;
      const seen = prompts.get(key) ?? { agent: run.traceName, ...prompt, firstSeen: run.startMs, runs: 0 };
      seen.runs += 1; seen.firstSeen = Math.min(seen.firstSeen, run.startMs); prompts.set(key, seen);
    }
  }
  const changes = new Map<string, Map<number, Seen[]>>();
  for (const seen of prompts.values()) {
    const starts = stepStarts.get(`${seen.agent}\n${seen.step}`) ?? [];
    const counts = seen.firstSeen === agentFirst.get(seen.agent)
      || (starts.some((at) => at < seen.firstSeen) && seen.runs >= 2 && seen.runs >= VERSION_MIN_SHARE * starts.filter((at) => at >= seen.firstSeen).length);
    if (!counts) continue;
    const byStart = changes.get(seen.agent) ?? new Map<number, Seen[]>();
    byStart.set(seen.firstSeen, [...(byStart.get(seen.firstSeen) ?? []), seen]); changes.set(seen.agent, byStart);
  }
  const starts = new Map([...changes].map(([agent, byStart]) => [agent, [...byStart.keys()].sort((a, b) => a - b)]));
  const runVersion = new Map<string, { id: string; number: number; startMs: number }>();
  for (const run of rangeRuns) {
    const list = starts.get(run.traceName) ?? [];
    const number = list.filter((at) => at <= run.startMs).length;
    if (number > 0) runVersion.set(run.runId, { id: demoGroupId(run.traceName, "version", String(Math.floor(list[number - 1]! / 1000))), number, startMs: list[number - 1]! });
  }
  return { changes, starts, runVersion };
}

/** Each agent's prompt versions, newest first, with how the filtered runs did on each, like `traceAgentVersions`. */
export function demoVersions(rangeRuns: DemoRun[], runs: DemoRun[]): AgentVersions[] {
  const { changes, starts, runVersion } = demoVersionRuns(rangeRuns);
  const members = new Map<string, DemoRun[]>();
  const totals = new Map<string, number>();
  for (const run of runs) {
    const version = runVersion.get(run.runId);
    if (!version) continue;
    const group = members.get(version.id) ?? [];
    group.push(run);
    members.set(version.id, group);
    totals.set(run.traceName, (totals.get(run.traceName) ?? 0) + 1);
  }
  const agentRuns = (agent: string) => totals.get(agent) ?? 0;
  return [...starts.keys()].sort((a, b) => agentRuns(b) - agentRuns(a) || a.localeCompare(b)).slice(0, VERSION_AGENT_LIMIT).map((agent) => {
    const list = starts.get(agent)!;
    const versions = list.map((startMs, index) => {
      const id = demoGroupId(agent, "version", String(Math.floor(startMs / 1000)));
      const group = members.get(id) ?? [];
      const newest = group.reduce<DemoRun | null>((best, run) => !best || run.startMs > best.startMs ? run : best, null);
      return {
        id, number: index + 1, startedAt: new Date(Math.floor(startMs / 1000) * 1000).toISOString(),
        prompts: (changes.get(agent)!.get(startMs) ?? []).map(({ id: promptId, step, preview }) => ({ id: promptId, step, preview })).sort((a, b) => a.step.localeCompare(b.step) || a.id.localeCompare(b.id)),
        runs: group.length, successRate: group.length ? group.filter((run) => !demoRunFailed(run)).length / group.length : 0,
        p50DurationMs: group.length ? percentile(group.map((run) => run.durationMs), 0.5) : 0,
        avgCostUsd: group.length ? group.reduce((sum, run) => sum + run.totalCostUsd, 0) / group.length : 0, sampleRunId: newest?.runId ?? "",
      };
    }).reverse().slice(0, VERSION_LIMIT);
    return { agent, totalVersions: list.length, versions };
  });
}

/** Readable topic names for the demo questions, like the ones a project with its own key gets. */
const DEMO_TOPIC_NAMES: Array<[RegExp, string]> = [
  [/tracking link/, "Track an order"], [/where is my order|check the status|shipped yet/, "Order status"], [/delivered but nothing/, "Delivered, not received"],
  [/arrived broken/, "Item arrived broken"], [/wrong size/, "Wrong size"], [/never showed up/, "Item never arrived"], [/changed my mind/, "Changed my mind"], [/charged twice/, "Charged twice"],
  [/email address/, "Change account email"], [/annual plan/, "Annual plan"], [/teammate/, "Add a teammate"], [/invoices/, "Find invoices"], [/after i cancel/, "Data after cancelling"],
  [/csv/, "Export data"], [/two-factor/, "Two-factor sign in"], [/monthly limit/, "Monthly limit"], [/slack/, "Connect Slack"], [/key is invalid/, "Invalid API key"],
  [/resetting my password/, "Sign-in problem"], [/shipping address/, "Change address"], [/cancel my subscription/, "Cancel subscription"], [/charged after cancelling/, "Charged after cancelling"],
  [/speak to a person|third time/, "Talk to a person"], [/answer was wrong/, "Wrong answer"], [/outage credit/, "Outage credit"],
  [/first trace/, "Send a first trace"], [/which sdk/, "Pick an SDK"], [/api key/, "Where to put the key"], [/first run shows/, "First run delay"], [/open support tickets/, "Ticket report"],
];

/** Topics of the demo runs, grouped by what each run was asked to do. */
export function demoTopics(runs: DemoRun[]) {
  const traces = [...runs].sort((a, b) => b.startMs - a.startMs).slice(0, TOPIC_TRACE_LIMIT);
  const inputs = new Map(traces.map((run) => [run.runId, run.input.toLowerCase()]));
  const grouped = groupTraceTopics(traces.map((run) => ({ runId: run.runId, input: run.input, hasError: demoRunFailed(run), timedOut: run.timeouts > 0, errorMessage: run.errors.at(-1)?.sample })));
  const topics = grouped.topics.map((topic) => {
    const votes = new Map<string, number>();
    for (const runId of topic.runIds) {
      const name = DEMO_TOPIC_NAMES.find(([pattern]) => pattern.test(inputs.get(runId) ?? ""))?.[1];
      if (name) votes.set(name, (votes.get(name) ?? 0) + 1);
    }
    const best = [...votes].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0];
    return topic.id === "other" || !best ? topic : { ...topic, name: best };
  });
  return { ...grouped, topics: mergeTopicsByName(topics), sampled: runs.length > traces.length };
}

export function demoActivity(filters: TraceListFilters, timeZone: string, nowMs = Date.now()): ActivityDay[] {
  const zone = activityTimeZone(timeZone);
  let format: Intl.DateTimeFormat;
  try { format = new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }); } catch { format = new Intl.DateTimeFormat("en-CA", { timeZone: "UTC", year: "numeric", month: "2-digit", day: "2-digit" }); }
  const days = new Map<string, ActivityDay>();
  for (const run of demoFilter({ ...filters, fromMs: nowMs - 371 * 86_400_000, toMs: nowMs }, undefined, nowMs)) {
    const day = format.format(run.startMs);
    const entry = days.get(day) ?? { day, traces: 0, errors: 0, costUsd: 0 };
    entry.traces++; entry.errors += demoRunFailed(run) ? 1 : 0; entry.costUsd += run.totalCostUsd;
    days.set(day, entry);
  }
  return [...days.values()].sort((a, b) => a.day.localeCompare(b.day));
}

export function demoMetadataKeys(filters: Pick<TraceListFilters, "fromMs" | "toMs">, nowMs = Date.now()) {
  const counts = new Map<string, number>();
  for (const run of demoFilter({ fromMs: filters.fromMs, toMs: filters.toMs }, undefined, nowMs)) for (const key of Object.keys(run.meta)) counts.set(key, (counts.get(key) ?? 0) + 1);
  return [...counts.entries()].map(([key, traces]) => ({ key, traces })).sort((a, b) => b.traces - a.traces || a.key.localeCompare(b.key));
}

/** The newest refund that timed out in the release the Home page's story is about. */
export function demoStoryRunId(nowMs = Date.now()) {
  const runs = demoFilter({ fromMs: nowMs - 30 * 86_400_000, toMs: nowMs, status: "error", facets: { traceName: ["refund-agent"], release: ["v1.14.0"] } }, undefined, nowMs);
  return runs.filter((run) => run.errors.some((error) => error.tool === "issue_refund")).reduce<DemoRun | undefined>((newest, run) => (!newest || run.startMs > newest.startMs ? run : newest), undefined)?.runId;
}

/** Everything the Overview and Costs pages show for the last `days` days, with the previous period for comparison. */
export function demoSummary(days: number, nowMs = Date.now()) {
  const span = days * 86_400_000;
  const current = demoFilter({ fromMs: nowMs - span, toMs: nowMs }, undefined, nowMs);
  const before = demoFilter({ fromMs: nowMs - 2 * span, toMs: nowMs - span }, undefined, nowMs);
  const filters: TraceListFilters = { fromMs: nowMs - span, toMs: nowMs };
  const models = new Map<string, { model: string; calls: number; costUsd: number; inputTokens: number; outputTokens: number }>();
  const names = new Map<string, { name: string; traces: number; errors: number; costUsd: number; p95: number[] }>();
  const releases = new Map<string, { release: string; traces: number; errors: number; costUsd: number; durations: number[]; first: number }>();
  const users = new Map<string, { user: string; traces: number; costUsd: number }>();
  const tools = new Map<string, { tool: string; calls: number; failures: number }>();
  const daily = new Map<string, { day: string; costUsd: number; traces: number; errors: number }>();
  for (const run of current) {
    for (const [model, usage] of Object.entries(run.modelUsage)) {
      const entry = models.get(model) ?? { model, calls: 0, costUsd: 0, inputTokens: 0, outputTokens: 0 };
      entry.calls += usage.calls; entry.costUsd += usage.costUsd; entry.inputTokens += usage.inputTokens; entry.outputTokens += usage.outputTokens;
      models.set(model, entry);
    }
    const name = names.get(run.traceName) ?? { name: run.traceName, traces: 0, errors: 0, costUsd: 0, p95: [] };
    name.traces++; name.errors += demoRunFailed(run) ? 1 : 0; name.costUsd += run.totalCostUsd; name.p95.push(run.durationMs); names.set(run.traceName, name);
    if (run.environment === "production" && run.release) {
      const release = releases.get(run.release) ?? { release: run.release, traces: 0, errors: 0, costUsd: 0, durations: [], first: run.startMs };
      release.traces++; release.errors += demoRunFailed(run) ? 1 : 0; release.costUsd += run.totalCostUsd; release.durations.push(run.durationMs); release.first = Math.min(release.first, run.startMs); releases.set(run.release, release);
    }
    if (run.endUserId) {
      const user = users.get(run.endUserId) ?? { user: run.endUserId, traces: 0, costUsd: 0 };
      user.traces++; user.costUsd += run.totalCostUsd; users.set(run.endUserId, user);
    }
    for (const tool of run.tools) {
      const entry = tools.get(tool) ?? { tool, calls: 0, failures: 0 };
      entry.calls++; entry.failures += run.errors.some((error) => error.tool === tool) ? 1 : 0; tools.set(tool, entry);
    }
    const day = stamp(Math.floor(run.startMs / 86_400_000) * 86_400_000).slice(0, 10);
    const bucket = daily.get(day) ?? { day, costUsd: 0, traces: 0, errors: 0 };
    bucket.costUsd += run.totalCostUsd; bucket.traces++; bucket.errors += demoRunFailed(run) ? 1 : 0; daily.set(day, bucket);
  }
  const failed = [...current].filter(demoRunFailed).slice(-6).reverse();
  return {
    days, stats: demoStats(current), failedCostUsd: current.reduce((sum, run) => sum + (demoRunFailed(run) ? run.totalCostUsd : 0), 0), previous: demoStats(before), histogram: demoHistogram(current, filters), errorGroups: demoErrorGroups(current),
    models: [...models.values()].sort((a, b) => b.costUsd - a.costUsd),
    traceNames: [...names.values()].map(({ p95, ...rest }) => ({ ...rest, p95DurationMs: percentile(p95, 0.95) })).sort((a, b) => b.traces - a.traces),
    releases: [...releases.values()].map(({ durations, ...rest }) => ({ ...rest, p95DurationMs: percentile(durations, 0.95) })).sort((a, b) => b.first - a.first),
    users: [...users.values()].sort((a, b) => b.costUsd - a.costUsd).slice(0, 8),
    tools: [...tools.values()].sort((a, b) => b.calls - a.calls),
    daily: [...daily.values()].sort((a, b) => a.day.localeCompare(b.day)),
    failed: failed.map((run) => ({ runId: run.runId, traceName: run.traceName, startedAt: stamp(run.startMs), durationMs: run.durationMs, errorType: run.firstErrorType, message: run.firstErrorMessage, release: run.release })),
    range: { from: filters.fromMs, to: filters.toMs },
  };
}

export const DEMO_DAILY_BUDGET_USD = 35;

/** The windowed rules on the Alerts page, of kinds a real project can set up. The minimum keeps one slow run at night from firing an alert. */
const DEMO_ALERT_RULES = [
  { name: "Failing steps", hours: 24, minRuns: 0, limit: 50, stepMinutes: 60, counts: () => true, value: (runs: DemoRun[]) => runs.reduce((sum, run) => sum + run.errorCount, 0) },
  { name: "Failed runs above 10", hours: 1, minRuns: 0, limit: 10, stepMinutes: 15, counts: (run: DemoRun) => run.environment === "production", value: (runs: DemoRun[]) => runs.filter(demoRunFailed).length },
  { name: "Slow answers", hours: 1, minRuns: 30, limit: 25, stepMinutes: 15, counts: (run: DemoRun) => run.environment === "production", value: (runs: DemoRun[]) => demoStats(runs).p95DurationMs / 1000 },
];

/** Alerts of the last 45 days, newest first: every rule is checked against the runs, so each entry can be found on Tracing. */
export function demoAlertHistory(nowMs = Date.now()) {
  const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
  const fromMs = nowMs - 45 * DAY;
  // Start well before the list does, so an alert already running at its edge keeps its real start.
  const checkMs = Math.floor((fromMs - 9 * DAY) / DAY) * DAY;
  const all = demoFilter({ fromMs: checkMs - DAY, toMs: nowMs }, undefined, nowMs).sort((a, b) => a.startMs - b.startMs);
  const incidents = demoIncidents(60, nowMs);
  const alerts: Array<{ rule: string; firedMs: number; resolvedMs: number | null; detail: string }> = [];

  const describe = (rule: (typeof DEMO_ALERT_RULES)[number], peak: number, firedMs: number, endMs: number) => {
    const kind = incidents.find((item) => item.startMs < endMs && item.endMs > firedMs - rule.hours * HOUR)?.kind;
    if (rule.name === "Slow answers") return `p95 reached ${Math.round(peak)} s${kind === "loop" ? " while the support agent repeated one search" : ""}`;
    const cause = kind === "outage" ? " while claude-sonnet-5-6 was overloaded" : kind === "loop" ? " while the help search was down" : "";
    return `${peak} failed ${rule.name === "Failing steps" ? "steps within a day" : "runs within an hour"} (limit ${rule.limit})${cause}`;
  };

  for (const rule of DEMO_ALERT_RULES) {
    const runs = all.filter(rule.counts);
    const step = rule.stepMinutes * MINUTE;
    const over: Array<{ firedMs: number; lastMs: number; peak: number }> = [];
    let first = 0, end = 0;
    for (let at = checkMs; at <= nowMs; at += step) {
      while (end < runs.length && runs[end]!.startMs < at) end++;
      while (first < end && runs[first]!.startMs < at - rule.hours * HOUR) first++;
      const value = end - first < rule.minRuns ? 0 : rule.value(runs.slice(first, end));
      if (value <= rule.limit) continue;
      const open = over.at(-1);
      // An alert resolves once a full window has stayed clear.
      if (open && at - open.lastMs <= rule.hours * HOUR) { open.lastMs = at; open.peak = Math.max(open.peak, value); }
      else over.push({ firedMs: at, lastMs: at, peak: value });
    }
    for (const { firedMs, lastMs, peak } of over) {
      const clearMs = lastMs + rule.hours * HOUR;
      alerts.push({ rule: rule.name, firedMs, resolvedMs: clearMs > nowMs ? null : clearMs, detail: describe(rule, peak, firedMs, lastMs) });
    }
  }

  const days = new Map<number, { spent: number; crossedMs: number }>();
  for (const run of all) {
    const day = Math.floor(run.startMs / DAY) * DAY;
    const entry = days.get(day) ?? { spent: 0, crossedMs: 0 };
    entry.spent += run.totalCostUsd;
    if (!entry.crossedMs && entry.spent > DEMO_DAILY_BUDGET_USD) entry.crossedMs = run.startMs;
    days.set(day, entry);
  }
  for (const [day, { spent, crossedMs }] of days) {
    if (!crossedMs) continue;
    const looped = incidents.some((item) => item.kind === "loop" && item.startMs >= day && item.startMs < day + DAY);
    alerts.push({ rule: `Daily spend over $${DEMO_DAILY_BUDGET_USD}`, firedMs: crossedMs, resolvedMs: day + DAY > nowMs ? null : day + DAY, detail: `$${spent.toFixed(2)} spent that day${looped ? ", most of it on repeated searches" : ""}` });
  }
  return alerts.filter((alert) => alert.firedMs >= fromMs).sort((a, b) => b.firedMs - a.firedMs);
}

/** The current time, read outside React components so pages stay pure. */
export const demoNow = () => Date.now();

/** Sessions or users of the demo project in the shape the Sessions and Users pages read, with the same filters, sorting and paging. */
function demoGroupRows(kind: GroupKind, filters: Pick<GroupFilters, "fromMs" | "toMs" | "query" | "environment" | "traceNames" | "excludedTraceNames">, nowMs: number): GroupRow[] {
  const key = kind === "session" ? "sessionId" : "endUserId";
  const otherKey = kind === "session" ? "endUserId" : "sessionId";
  const groups = new Map<string, { runs: DemoRun[]; others: Set<string> }>();
  const needle = filters.query?.toLowerCase();
  for (const run of demoFilter({ fromMs: filters.fromMs, toMs: filters.toMs }, undefined, nowMs)) {
    if (kind === "session" && ((filters.traceNames?.length && !filters.traceNames.includes(run.traceName)) || filters.excludedTraceNames?.includes(run.traceName))) continue;
    if (!run[key] || (filters.environment && run.environment !== filters.environment)) continue;
    if (needle && !run[key].toLowerCase().includes(needle) && !run[otherKey].toLowerCase().includes(needle)) continue;
    const group = groups.get(run[key]) ?? { runs: [], others: new Set<string>() };
    group.runs.push(run); group.others.add(run[otherKey]); groups.set(run[key], group);
  }
  return [...groups.entries()].map(([id, { runs, others }]) => {
    const first = Math.min(...runs.map((run) => run.startMs)), last = Math.max(...runs.map((run) => run.startMs + run.durationMs));
    const cost = new Map<string, number>();
    for (const run of runs) cost.set(run.modelId, (cost.get(run.modelId) ?? 0) + run.totalCostUsd);
    return {
      id, runs: runs.length, spanCount: runs.reduce((sum, run) => sum + run.spanCount, 0), failedRuns: runs.filter(demoRunFailed).length,
      totalCostUsd: runs.reduce((sum, run) => sum + run.totalCostUsd, 0), inputTokens: runs.reduce((sum, run) => sum + run.inputTokens, 0), outputTokens: runs.reduce((sum, run) => sum + run.outputTokens, 0),
      firstSeenAt: stamp(first), lastSeenAt: stamp(last), spanSeconds: Math.round((last - first) / 1000), others: others.size, other: runs[0][otherKey],
      environment: runs[0].environment, topModel: [...cost.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "",
      outcomes: [...runs].sort((a, b) => a.startMs - b.startMs).map(demoRunFailed),
      labels: kind === "session" ? findUnhappySignals([...runs].sort((a, b) => a.startMs - b.startMs).map((run) => previewText(run.input))).labels : [],
    };
  });
}

export function demoGroups(kind: GroupKind, filters: GroupFilters, nowMs = Date.now()) {
  const all = demoGroupRows(kind, filters, nowMs).filter((row) => (filters.status === "error" ? row.failedRuns > 0 : filters.status === "healthy" ? row.failedRuns === 0 : true));
  const value = (row: GroupRow) => {
    switch (filters.sort) {
      case "firstSeenAt": return row.firstSeenAt;
      case "runs": return row.runs;
      case "failedRuns": return row.failedRuns;
      case "totalCostUsd": return row.totalCostUsd;
      case "tokens": return row.inputTokens + row.outputTokens;
      case "spanSeconds": return row.spanSeconds;
      case "id": return row.id;
      default: return row.lastSeenAt;
    }
  };
  const sign = filters.direction === "asc" ? 1 : -1;
  all.sort((a, b) => { const x = value(a), y = value(b); return (x < y ? -1 : x > y ? 1 : 0) * sign || a.id.localeCompare(b.id); });
  const environments = new Map<string, Set<string>>();
  const key = kind === "session" ? "sessionId" : "endUserId";
  for (const run of demoFilter({ fromMs: filters.fromMs, toMs: filters.toMs }, undefined, nowMs)) {
    if (kind === "session" && ((filters.traceNames?.length && !filters.traceNames.includes(run.traceName)) || filters.excludedTraceNames?.includes(run.traceName))) continue;
    if (!run[key]) continue;
    const needle = filters.query?.toLowerCase();
    const other = kind === "session" ? run.endUserId : run.sessionId;
    if (kind === "session" && (!run[key] || !run.environment || (needle && !run[key].toLowerCase().includes(needle) && !other.toLowerCase().includes(needle)))) continue;
    const set = environments.get(run.environment) ?? new Set<string>();
    set.add(run[key]);
    environments.set(run.environment, set);
  }
  const stats: GroupStats = {
    groups: all.length, runs: all.reduce((sum, row) => sum + row.runs, 0), failedRuns: all.reduce((sum, row) => sum + row.failedRuns, 0), groupsWithErrors: all.filter((row) => row.failedRuns > 0).length,
    totalCostUsd: all.reduce((sum, row) => sum + row.totalCostUsd, 0), tokens: all.reduce((sum, row) => sum + row.inputTokens + row.outputTokens, 0),
  };
  return {
    rows: all.slice(filters.page * filters.pageSize, (filters.page + 1) * filters.pageSize), total: all.length, stats, page: filters.page, pageSize: filters.pageSize,
    environments: [...environments.entries()].map(([value, ids]) => ({ value, groups: ids.size })).sort((a, b) => b.groups - a.groups),
  };
}

export function demoGroupDetail(kind: GroupKind, id: string, nowMs = Date.now()) {
  const key = kind === "session" ? "sessionId" : "endUserId";
  const otherKey = kind === "session" ? "endUserId" : "sessionId";
  const runs = demoFilter({ fromMs: nowMs - 90 * 86_400_000, toMs: nowMs }, undefined, nowMs).filter((run) => run[key] === id);
  const row = demoGroupRows(kind, { fromMs: nowMs - 90 * 86_400_000, toMs: nowMs }, nowMs).find((item) => item.id === id) ?? null;
  const siblings = new Map<string, { id: string; runs: number; failedRuns: number; totalCostUsd: number; lastMs: number }>();
  for (const run of runs) {
    const entry = siblings.get(run[otherKey]) ?? { id: run[otherKey], runs: 0, failedRuns: 0, totalCostUsd: 0, lastMs: 0 };
    entry.runs++; entry.failedRuns += demoRunFailed(run) ? 1 : 0; entry.totalCostUsd += run.totalCostUsd; entry.lastMs = Math.max(entry.lastMs, run.startMs); siblings.set(entry.id, entry);
  }
  return { row, siblings: [...siblings.values()].sort((a, b) => b.lastMs - a.lastMs).slice(0, 25).map(({ lastMs, ...rest }) => ({ ...rest, lastSeenAt: stamp(lastMs) })) };
}

/** The cost breakdowns the dashboard widgets read, for the last `days` days of the demo project. */
export function demoCostStats(days: number, nowMs = Date.now()) {
  const daily = new Map<string, { day: string; totalCostUsd: number; spanCount: number }>();
  const models = new Map<string, { modelId: string; totalCostUsd: number; spanCount: number }>();
  const tools = new Map<string, { toolName: string; totalCostUsd: number; spanCount: number }>();
  const users = new Map<string, { endUserId: string; totalCostUsd: number; totalTokens: number; spanCount: number }>();
  for (const run of demoFilter({ fromMs: nowMs - days * 86_400_000, toMs: nowMs }, undefined, nowMs)) {
    const day = stamp(Math.floor(run.startMs / 86_400_000) * 86_400_000).slice(0, 10);
    const bucket = daily.get(day) ?? { day, totalCostUsd: 0, spanCount: 0 };
    bucket.totalCostUsd += run.totalCostUsd; bucket.spanCount += run.spanCount; daily.set(day, bucket);
    for (const [modelId, usage] of Object.entries(run.modelUsage)) {
      const entry = models.get(modelId) ?? { modelId, totalCostUsd: 0, spanCount: 0 };
      entry.totalCostUsd += usage.costUsd; entry.spanCount += usage.calls; models.set(modelId, entry);
    }
    for (const span of demoSteps(run)) {
      if (!span.toolName) continue;
      const entry = tools.get(span.toolName) ?? { toolName: span.toolName, totalCostUsd: 0, spanCount: 0 };
      entry.totalCostUsd += span.costUsd; entry.spanCount++; tools.set(span.toolName, entry);
    }
    if (!run.endUserId) continue;
    const user = users.get(run.endUserId) ?? { endUserId: run.endUserId, totalCostUsd: 0, totalTokens: 0, spanCount: 0 };
    user.totalCostUsd += run.totalCostUsd; user.totalTokens += run.inputTokens + run.outputTokens; user.spanCount += run.spanCount; users.set(run.endUserId, user);
  }
  const byCost = <T extends { totalCostUsd: number }>(items: Map<string, T>, limit: number) => [...items.values()].sort((a, b) => b.totalCostUsd - a.totalCostUsd).slice(0, limit);
  return { dailyCosts: [...daily.values()].sort((a, b) => a.day.localeCompare(b.day)), modelCosts: byCost(models, 10), toolCosts: byCost(tools, 10), userCosts: byCost(users, 10) };
}

/** The demo project's environments, busiest first, shaped like the environments route. */
export function demoEnvironments(nowMs = Date.now()) {
  const counts = new Map<string, number>();
  for (const run of demoRuns(nowMs)) if (run.environment) counts.set(run.environment, (counts.get(run.environment) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([value, runs]) => ({ value, runs }));
}

/** Yesterday's failure digest for the demo project, worked out like the live one. */
export function demoDailyFailures(nowMs = Date.now()) {
  const window = dailyWindows(nowMs);
  const groupsIn = (range: { fromMs: number; toMs: number }) => demoErrorGroups(demoRuns(nowMs).filter((run) => run.startMs >= range.fromMs && run.startMs <= range.toMs)).groups;
  const runsIn = (range: { fromMs: number; toMs: number }) => demoRuns(nowMs).filter((run) => run.startMs >= range.fromMs && run.startMs <= range.toMs);
  return dailyFailureDigest(groupsIn(window.yesterday), groupsIn(window.before), { day: window.day, ...window.yesterday }, 3, summarizeDay(demoStats(runsIn(window.yesterday)), demoStats(runsIn(window.before))));
}

/** The demo project's agents over the last 7 days, worked out like the live table. */
export function demoAgentTable(nowMs = Date.now()) {
  const { fromMs, toMs } = agentTableRange(nowMs);
  return agentRows(demoRuns(nowMs).filter((run) => run.startMs >= fromMs && run.startMs <= toMs).map((run) => ({ ...run, errorCount: demoRunFailed(run) ? run.errorCount : 0 })));
}
