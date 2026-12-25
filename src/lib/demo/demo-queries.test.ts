import assert from "node:assert/strict";
import { register } from "node:module";
import { pathToFileURL } from "node:url";
import test from "node:test";

// Resolve hook for "@/" and extensionless relative imports.
const srcUrl = pathToFileURL(process.cwd() + "/src/").href;
const hooks = `
  export async function resolve(specifier, context, next) {
    if (specifier.startsWith("@/")) {
      return next(${JSON.stringify(srcUrl)} + specifier.slice(2) + ".ts", context);
    }
    if (/^\\.\\.?\\//.test(specifier) && !/\\.[a-z]+$/.test(specifier)) {
      return next(specifier + ".ts", context);
    }
    return next(specifier, context);
  }`;
register("data:text/javascript," + encodeURIComponent(hooks));

const queries = await import("./demo-queries.ts");
const { groupReleases, releaseFieldsFromRow } = await import("../error-group-release.ts");

const NOW = Date.UTC(2026, 5, 15, 12, 0, 0);
const DAY = 86_400_000;
const WEEK = { fromMs: NOW - 7 * DAY, toMs: NOW };
const EMPTY = { fromMs: 0, toMs: 1 };

test("demoFilter limits runs to the time window and is empty for an empty window", () => {
  const runs = queries.demoFilter(WEEK, undefined, NOW);
  assert.ok(runs.length > 0);
  for (const run of runs) assert.ok(run.startMs >= WEEK.fromMs && run.startMs <= WEEK.toMs);
  assert.deepEqual(queries.demoFilter(EMPTY, undefined, NOW), []);
});

test("demoFilter status filters partition the runs", () => {
  const all = queries.demoFilter(WEEK, undefined, NOW).length;
  const failed = queries.demoFilter({ ...WEEK, status: "error" }, undefined, NOW);
  const healthy = queries.demoFilter({ ...WEEK, status: "healthy" }, undefined, NOW);
  assert.ok(failed.every((run) => run.errorCount > 0 && !run.recovered));
  assert.ok(healthy.every((run) => run.errorCount === 0));
  // Like stored runs, the one run that a retry saved is neither failed nor free of errors.
  assert.equal(failed.length + healthy.length + 1, all);
});

test("demoFilter applies facet, query and numeric filters", () => {
  const [first] = queries.demoFilter(WEEK, undefined, NOW);
  assert.ok(first);
  const byName = queries.demoFilter({ ...WEEK, facets: { traceName: [first.traceName] } }, undefined, NOW);
  assert.ok(byName.length > 0 && byName.every((run) => run.traceName === first.traceName));
  const excluded = queries.demoFilter({ ...WEEK, excludeFacets: { traceName: [first.traceName] } }, undefined, NOW);
  assert.ok(excluded.every((run) => run.traceName !== first.traceName));
  assert.deepEqual(queries.demoFilter({ ...WEEK, query: first.runId.toUpperCase() }, undefined, NOW).map((run) => run.runId), [first.runId]);
  assert.deepEqual(queries.demoFilter({ ...WEEK, query: "no-such-text-zzz" }, undefined, NOW), []);
  const slow = queries.demoFilter({ ...WEEK, minLatencyMs: 5000, maxCostUsd: 1 }, undefined, NOW);
  assert.ok(slow.every((run) => run.durationMs >= 5000 && run.totalCostUsd <= 1));
});

test("demoFilter ownFacet leaves that facet out of the filtering", () => {
  const [first] = queries.demoFilter(WEEK, undefined, NOW);
  assert.ok(first);
  const filters = { ...WEEK, facets: { environment: ["__none__"] } };
  assert.deepEqual(queries.demoFilter(filters, undefined, NOW), []);
  assert.ok(queries.demoFilter(filters, "environment", NOW).length > 0);
});

test("demoList sorts, pages and clamps page size", () => {
  const runs = queries.demoFilter(WEEK, undefined, NOW);
  const list = queries.demoList(runs, { ...WEEK, sort: "latency", direction: "asc", pageSize: 1, page: 0 });
  assert.equal(list.total, runs.length);
  assert.equal(list.pageSize, 10);
  assert.equal(list.rows.length, Math.min(10, runs.length));
  const durations = list.rows.map((row) => Number(row.durationMs));
  assert.deepEqual(durations, [...durations].sort((a, b) => a - b));
  const huge = queries.demoList(runs, { ...WEEK, pageSize: 9999, page: -3 });
  assert.equal(huge.pageSize, 200);
  assert.equal(huge.page, 0);
  const withExtras = queries.demoList(runs, WEEK, { extras: ["llmCalls", "rootType"], meta: ["missing"] });
  assert.equal(withExtras.rows[0]?.rootType, "agent");
  assert.deepEqual(withExtras.rows[0]?.meta, { missing: "" });
});

test("demoList handles empty input", () => {
  assert.deepEqual(queries.demoList([], EMPTY), { rows: [], total: 0, page: 0, pageSize: 50 });
});

test("demoStats totals runs and returns zeros when empty", () => {
  const runs = queries.demoFilter(WEEK, undefined, NOW);
  const stats = queries.demoStats(runs);
  assert.equal(stats.traces, runs.length);
  assert.equal(stats.errors, runs.filter((run) => run.errorCount > 0 && !run.recovered).length);
  assert.equal(stats.recovered, 1);
  assert.ok(stats.p95DurationMs >= stats.p50DurationMs);
  assert.ok(stats.p99DurationMs >= stats.p95DurationMs);
  assert.ok(stats.p99DurationMs <= Math.max(...runs.map((run) => run.durationMs)));
  assert.deepEqual(queries.demoStats([]), {
    traces: 0, recovered: 0, runningTraces: 0, errors: 0, p50DurationMs: 0, p95DurationMs: 0, p99DurationMs: 0, totalCostUsd: 0, inputTokens: 0, outputTokens: 0,
  });
});

test("demoHistogram buckets every run in ascending order", () => {
  const runs = queries.demoFilter(WEEK, undefined, NOW);
  const { bucketSeconds, buckets } = queries.demoHistogram(runs, WEEK);
  assert.ok(bucketSeconds >= 60);
  assert.equal(buckets.reduce((sum, bucket) => sum + bucket.traces, 0), runs.length);
  assert.deepEqual(buckets.map((bucket) => bucket.bucket), buckets.map((bucket) => bucket.bucket).sort());
  assert.deepEqual(queries.demoHistogram([], EMPTY), { bucketSeconds: 60, buckets: [] });
});

test("demoFacets counts values and omits facets with no values", () => {
  const facets = queries.demoFacets(WEEK, NOW);
  const names = facets.traceName ?? [];
  assert.ok(names.length > 0);
  assert.equal(names.reduce((sum, item) => sum + item.traces, 0), queries.demoFilter(WEEK, undefined, NOW).length);
  assert.deepEqual(queries.demoFacets(EMPTY, NOW), {});
});

test("demoErrorGroups groups errors by id, most frequent first", () => {
  const runs = queries.demoFilter(WEEK, undefined, NOW);
  const { total, groups } = queries.demoErrorGroups(runs);
  assert.ok(total >= groups.length);
  for (let i = 1; i < groups.length; i++) assert.ok(groups[i - 1]!.count >= groups[i]!.count);
  const errorTotal = runs.reduce((sum, run) => sum + run.errors.length, 0);
  assert.ok(groups.reduce((sum, group) => sum + group.count, 0) <= errorTotal);
  assert.deepEqual(queries.demoErrorGroups([]), { total: 0, groups: [] });
});

test("demoErrorGroups counts the distinct users a group hit", () => {
  const base = queries.demoFilter(WEEK, undefined, NOW).find((run) => run.errors.length > 0)!;
  const run = (runId: string, endUserId: string) => ({ ...base, runId, endUserId, errors: [base.errors[0]!] });
  const [group] = queries.demoErrorGroups([run("a", "anna"), run("b", "anna"), run("c", "bo"), run("d", "")]).groups;
  assert.equal(group!.traces, 4);
  assert.equal(group!.users, 2);
});

test("groupReleases reports the first and latest release of a group seen across two releases", () => {
  assert.deepEqual(
    groupReleases([
      { release: "v1.14.0", at: "2026-06-10 09:00:00" },
      { release: "v1.13.2", at: "2026-06-08 09:00:00" },
      { release: "", at: "2026-06-12 09:00:00" },
    ]),
    { firstRelease: "v1.13.2", lastRelease: "v1.14.0" },
  );
  assert.deepEqual(groupReleases([{ release: "", at: "2026-06-08 09:00:00" }]), {});
  assert.deepEqual(releaseFieldsFromRow({ firstRelease: "", lastRelease: null }), {});
});

test("demoErrorGroups adds releases only for runs that carry one", () => {
  const base = queries.demoFilter(WEEK, undefined, NOW).find((run) => run.errors.length > 0)!;
  const error = base.errors[0]!;
  const run = (runId: string, startMs: number, release: string) => ({ ...base, runId, startMs, release, errors: [error] });
  const [two] = queries.demoErrorGroups([run("a", NOW - 3 * DAY, "v1.13.2"), run("b", NOW - DAY, "v1.14.0")]).groups;
  assert.equal(two!.firstRelease, "v1.13.2");
  assert.equal(two!.lastRelease, "v1.14.0");
  const [none] = queries.demoErrorGroups([run("c", NOW - DAY, "")]).groups;
  assert.ok(!("firstRelease" in none!) && !("lastRelease" in none!));
});

test("demoActivity returns sorted days that add up, and survives a bad time zone", () => {
  const days = queries.demoActivity({ fromMs: 0, toMs: NOW }, "UTC", NOW);
  assert.ok(days.length > 0);
  assert.deepEqual(days.map((day) => day.day), days.map((day) => day.day).sort());
  const bad = queries.demoActivity({ fromMs: 0, toMs: NOW }, "Not/AZone", NOW);
  assert.equal(bad.reduce((sum, day) => sum + day.traces, 0), days.reduce((sum, day) => sum + day.traces, 0));
});

test("demoMetadataKeys counts keys and is empty for an empty window", () => {
  const keys = queries.demoMetadataKeys(WEEK, NOW);
  for (let i = 1; i < keys.length; i++) assert.ok(keys[i - 1]!.traces >= keys[i]!.traces);
  assert.deepEqual(queries.demoMetadataKeys(EMPTY, NOW), []);
});

test("demoSummary compares the current period with the previous one", () => {
  const summary = queries.demoSummary(7, NOW);
  assert.equal(summary.days, 7);
  assert.equal(summary.stats.traces, queries.demoFilter(WEEK, undefined, NOW).length);
  assert.deepEqual(summary.range, { from: WEEK.fromMs, to: WEEK.toMs });
  assert.ok(summary.users.length <= 8);
  assert.ok(summary.failed.length <= 6);
  assert.equal(summary.daily.reduce((sum, day) => sum + day.traces, 0), summary.stats.traces);
});

test("demoGroups and demoGroupDetail cover sessions and users", () => {
  const filters = { ...WEEK, status: "all" as const, sort: "runs" as const, direction: "desc" as const, page: 0, pageSize: 5 };
  for (const kind of ["session", "user"] as const) {
    const result = queries.demoGroups(kind, filters, NOW);
    assert.ok(result.total > 0);
    assert.ok(result.rows.length <= 5);
    assert.equal(result.stats.groups, result.total);
    const [top] = result.rows;
    const detail = queries.demoGroupDetail(kind, top!.id, NOW);
    assert.equal(detail.row?.id, top!.id);
    assert.equal(queries.demoGroupDetail(kind, "missing-id", NOW).row, null);
  }
  const none = queries.demoGroups("session", { ...filters, ...EMPTY }, NOW);
  assert.deepEqual([none.rows, none.total, none.environments], [[], 0, []]);
});

test("demoCostStats returns ordered breakdowns and empty ones for zero days", () => {
  const stats = queries.demoCostStats(7, NOW);
  assert.ok(stats.dailyCosts.length > 0);
  assert.ok(stats.modelCosts.length <= 10);
  for (let i = 1; i < stats.userCosts.length; i++) assert.ok(stats.userCosts[i - 1]!.totalCostUsd >= stats.userCosts[i]!.totalCostUsd);
  assert.deepEqual(queries.demoCostStats(0, NOW), { dailyCosts: [], modelCosts: [], toolCosts: [], userCosts: [] });
});

test("demoTopics groups the filtered demo runs and is empty without runs", () => {
  const runs = queries.demoFilter(WEEK, undefined, NOW);
  const { total, sampled, topics } = queries.demoTopics(runs);
  assert.equal(sampled, runs.length > 2000);
  assert.ok(total > 0 && topics.length > 0);
  assert.ok(topics.reduce((sum, topic) => sum + topic.count, 0) <= runs.length);
  const issues = topics.flatMap((topic) => topic.issues);
  assert.ok(issues.length > 0 && issues.every((issue) => issue.message), "every demo issue shows its error");
  assert.deepEqual(queries.demoTopics([]), { total: 0, topics: [], sampled: false });
});

test("demoFilter with a topic keeps only that topic's runs", () => {
  const runs = queries.demoFilter(WEEK, undefined, NOW);
  const topic = queries.demoTopics(runs).topics[0]!;
  const filtered = queries.demoFilter({ ...WEEK, topic: topic.id }, undefined, NOW);
  assert.deepEqual(filtered.map((run) => run.runId).sort(), [...topic.runIds].sort());
  assert.ok(filtered.length < runs.length);
  assert.deepEqual(queries.demoFilter({ ...WEEK, topic: "deadbeef" }, undefined, NOW), []);
});

test("demoFilter with a topic matches every Topics page tile, including tiles merged by name", () => {
  const runs = queries.demoFilter(WEEK, undefined, NOW);
  for (const topic of queries.demoTopics(runs).topics) {
    const filtered = queries.demoFilter({ ...WEEK, topic: topic.id }, undefined, NOW);
    assert.deepEqual(filtered.map((run) => run.runId).sort(), [...topic.runIds].sort(), topic.name);
  }
});

test("demoPaths ranks the steps runs took, and picking a path lists exactly its runs", () => {
  const runs = queries.demoFilter(WEEK, undefined, NOW);
  const { paths, totalPaths, totalRuns } = queries.demoPaths(runs);
  assert.ok(paths.length > 1 && paths.length <= 20 && totalPaths >= paths.length);
  assert.equal(totalRuns, runs.length);
  for (let i = 1; i < paths.length; i++) assert.ok(paths[i - 1].runs >= paths[i].runs);
  for (const path of paths) {
    assert.match(path.id, /^[0-9a-f]{16}$/);
    assert.ok(path.steps.length > 0 && !path.steps.some((step, i) => step === path.steps[i - 1]), "repeats in a row are folded");
    assert.ok(!path.steps.some((step) => step.startsWith("agent:")), "the root agent step is left out");
    assert.ok(path.p50DurationMs <= path.p95DurationMs && path.successRate >= 0 && path.successRate <= 1);
    const filtered = queries.demoFilter({ ...WEEK, path: path.id }, undefined, NOW);
    assert.equal(filtered.length, path.runs);
    assert.ok(filtered.every((run) => run.traceName === path.agent));
  }
});

test("demoVersions marks the support prompt change and picking a version lists exactly its runs", () => {
  const DAY_RANGE = { fromMs: NOW - DAY, toMs: NOW };
  const runs = queries.demoFilter(DAY_RANGE, undefined, NOW);
  const agents = queries.demoVersions(runs, runs);
  const support = agents.find((agent) => agent.agent === "support-agent");
  assert.ok(support && support.totalVersions === 2, "one change in the last day: the v19 prompt, not the fallback prompt");
  const [after, before] = support.versions;
  assert.ok(after.prompts.some((prompt) => prompt.preview.startsWith("You are the support agent for Northwind. Answer in two sentences")));
  assert.ok(Date.parse(after.startedAt) > NOW - DAY / 2 - 60_000 && Date.parse(after.startedAt) < NOW);
  assert.ok(after.avgCostUsd < before.avgCostUsd && after.p50DurationMs < before.p50DurationMs, "shorter answers are cheaper and faster");
  for (const version of support.versions) {
    const filtered = queries.demoFilter({ ...DAY_RANGE, version: version.id }, undefined, NOW);
    assert.equal(filtered.length, version.runs);
    assert.ok(filtered.every((run) => run.traceName === "support-agent"));
  }
});

test("demoDailyFailures lists at most three of yesterday's groups, most users hit first", () => {
  const digest = queries.demoDailyFailures(NOW);
  assert.ok(digest.groups.length > 0 && digest.groups.length <= 3);
  assert.ok(digest.totalGroups >= digest.groups.length);
  for (let i = 1; i < digest.groups.length; i++) assert.ok((digest.groups[i - 1]!.users ?? 0) >= (digest.groups[i]!.users ?? 0));
});

test("90-day summaries count every run and keep filtered version membership separate", () => {
  const range = { fromMs: NOW - 90 * DAY, toMs: NOW };
  const runs = queries.demoFilter(range, undefined, NOW);
  const count = (agents: ReturnType<typeof queries.demoVersions>) =>
    agents.flatMap((agent) => agent.versions).reduce((sum, version) => sum + version.runs, 0);
  // A run without a model call has no prompt, so it belongs to no version. The phone call is the only one.
  const prompted = runs.filter((run) => run.llmCalls > 0);
  assert.equal(runs.length - prompted.length, 1);
  const sample = prompted.slice(-100);
  const all = queries.demoVersions(runs, runs);
  assert.equal(count(all), prompted.length);
  assert.equal(count(queries.demoVersions(runs, sample)), sample.length);
  assert.equal(queries.demoPaths(runs).totalRuns, runs.length);
  assert.equal(count(all), prompted.length);
});

test("a selected facet only relaxes its own counts", () => {
  const facets = queries.demoFacets({ ...WEEK, facets: { traceName: ["support-agent"] } }, NOW);
  assert.deepEqual(facets.traceName, queries.demoFacets(WEEK, NOW).traceName);
  const selected = queries.demoFilter({ ...WEEK, facets: { traceName: ["support-agent"] } }, undefined, NOW);
  assert.equal(facets.environment?.reduce((total, item) => total + item.traces, 0), selected.length);
});
