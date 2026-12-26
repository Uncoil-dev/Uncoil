// @vitest-environment node
// Runs the All projects queries against a real ClickHouse. Skipped unless CLICKHOUSE_URL is set:
//   CLICKHOUSE_URL=http://127.0.0.1:8123 npx vitest run src/lib/projects-overview.integration.test.ts
import { beforeAll, describe, expect, it } from "vitest";
import { readFailedRun, readProjectsOverview } from "./projects-overview-data";
import { traceStats } from "./tinybird";

const url = process.env.CLICKHOUSE_URL;
if (url && (!["127.0.0.1", "localhost"].includes(new URL(url).hostname) || process.env.CLICKHOUSE_DATABASE !== "tracify_preview")) {
  throw new Error("Use a disposable local ClickHouse and explicitly set CLICKHOUSE_DATABASE=tracify_preview");
}
const NOW = Date.now();
const [A, B, QUIET, TESTS, FRESH, OTHER] = ["ov_a", "ov_b", "ov_quiet", "ov_tests", "ov_fresh", "ov_other"];
const team = [A, B, QUIET, TESTS, FRESH].map((_id) => ({ _id, planTier: "team" }));

async function run(sql: string) {
  const res = await fetch(`${url}/?database=${process.env.CLICKHOUSE_DATABASE}`, { method: "POST", headers: { Authorization: `Basic ${Buffer.from(`${process.env.CLICKHOUSE_USER}:${process.env.CLICKHOUSE_PASSWORD}`).toString("base64")}` }, body: sql });
  if (!res.ok) throw new Error(await res.text());
}

type Step = { project: string; run: string; id: string; parent?: string; type?: string; tool?: string; model?: string; err?: string; message?: string; ms?: number; cost?: number; user?: string; minutesAgo: number; /** Seconds after the run began. */ at?: number; tags?: string[]; input?: string };
async function insert(steps: Step[]) {
  const values = steps.map((s) => `('${s.id}','${s.run}','${s.project}','${s.type ?? "tool"}','${s.input ?? ""}',${s.ms ?? 100},${s.cost ?? 0},'${s.model ?? ""}','${s.tool ?? ""}','${s.parent ?? ""}','${s.user ?? ""}',[${(s.tags ?? []).map((t) => `'${t}'`).join(",")}],'agent','${s.err ?? ""}','${s.message ?? ""}',toDateTime(${Math.floor((NOW - s.minutesAgo * 60_000) / 1000) + (s.at ?? 0)}))`);
  await run(`INSERT INTO spans (spanId,runId,projectId,spanType,input,latencyMs,costUsd,modelId,toolName,parentSpanId,endUserId,tags,traceName,errorType,errorMessage,createdAt) VALUES ${values.join(",")}`);
}
/** plan, then search; a failed run stops there and a good one goes on to reply. */
function agentRun(project: string, runId: string, minutesAgo: number, { fail = false, user = "" } = {}): Step[] {
  const base = { project, run: runId, minutesAgo };
  return [
    { ...base, id: `${runId}-root`, type: "agent", ms: 2000, user, input: "Where is my order?", ...(fail && { err: "TimeoutError", message: "search timed out" }) },
    { ...base, id: `${runId}-plan`, parent: `${runId}-root`, type: "llm", model: "claude-x", cost: 0.01 },
    { ...base, id: `${runId}-search`, parent: `${runId}-root`, at: 1, tool: "search", ms: 4000, ...(fail && { err: "TimeoutError", message: "search timed out" }) },
    ...(fail ? [] : [{ ...base, id: `${runId}-reply`, parent: `${runId}-root`, at: 5, tool: "send_reply" }]),
  ];
}
const read = (projects = team, range: "24h" | "7d" | "30d" | null = null, resolved: Record<string, number> = {}) => readProjectsOverview(projects, range, "Europe/Oslo", async () => resolved, NOW);

describe.skipIf(!url)("all projects against ClickHouse", () => {
  beforeAll(async () => {
    await run(`ALTER TABLE spans DELETE WHERE startsWith(projectId, 'ov_') SETTINGS mutations_sync = 2`);
    await insert([
      ...Array.from({ length: 700 }, (_, i) => agentRun(A, `run${i}`, 90)).flat(),
      ...agentRun(A, "bad1", 60, { fail: true, user: "anna" }), ...agentRun(A, "bad2", 50, { fail: true, user: "bo" }),
      // Two projects can use the same run id.
      ...agentRun(B, "bad1", 40, { fail: true, user: "anna" }), ...agentRun(B, "ok", 30),
      ...agentRun(B, "old", 26 * 60),
      ...agentRun(QUIET, "long-ago", 60 * 24 * 12),
      { project: TESTS, run: "doctor_1", id: "d1", minutesAgo: 10, tags: ["uncoil-test-trace"] },
      ...agentRun(OTHER, "secret", 5, { fail: true, user: "eve" }),
    ]);
  });

  it("counts every run of a busy project, the same as the project's own page", async () => {
    const { projects, totals, range, slots } = await read();
    const a = projects.find((p) => p.projectId === A)!;
    expect(range).toBe("24h");
    expect(a).toMatchObject({ runs: 702, failed: 2, model: "claude-x", medianMs: 2000 });
    expect(a.costUsd).toBeCloseTo(7.02);
    const own = await traceStats(A, { fromMs: slots[0], toMs: NOW });
    expect([a.runs, a.failed]).toEqual([own.traces, own.errors]);
    expect(a.slots.reduce((sum, n) => sum + n)).toBe(702);
    expect(a.failedSlots.reduce((sum, n) => sum + n)).toBe(2);
    expect(totals).toMatchObject({ runs: 704, failed: 3, before: { runs: 1, failed: 0 } });
  });

  it("joins the same failure across projects and never reads another workspace", async () => {
    const { failures, projects } = await read();
    expect(failures).toHaveLength(1);
    expect(failures[0]).toMatchObject({ step: "search", timedOut: true, runs: 3, users: 2, sample: { projectId: B, runId: "bad1", spanId: "bad1-search" } });
    expect(failures[0].projects.map((p) => [p.projectId, p.runs])).toEqual([[A, 2], [B, 1]]);
    expect(failures[0].projects[0].since).toBe(new Date(Math.floor((NOW - 60 * 60_000) / 1000 + 1) * 1000).toISOString());
    expect(JSON.stringify({ failures, projects })).not.toContain("secret");
  });

  it("leaves out a failure that was marked resolved after it last happened", async () => {
    const { failures } = await read();
    expect((await read(team, null, { [failures[0].id]: NOW })).failures).toEqual([]);
  });

  it("tells quiet projects, test runs and new projects apart", async () => {
    const by = new Map((await read()).projects.map((p) => [p.projectId, p]));
    expect(by.get(QUIET)).toMatchObject({ runs: 0, onlyTests: false, last: { runId: "long-ago", state: "finished", preview: "Where is my order?" } });
    expect(by.get(TESTS)).toMatchObject({ runs: 0, last: null, onlyTests: true });
    expect(by.get(FRESH)).toMatchObject({ runs: 0, last: null, onlyTests: false });
    expect(by.get(B)!.last).toMatchObject({ runId: "ok", state: "finished" });
  });

  it("covers a longer time by itself when nothing ran today, and leaves out a past the plan does not keep", async () => {
    const quiet = await read([{ _id: QUIET, planTier: "free" }]);
    expect(quiet).toMatchObject({ range: "30d", quietDay: true, totals: { runs: 1, before: null } });
    expect((await read([{ _id: QUIET, planTier: "free" }], "24h")).range).toBe("24h");
  });

  it("shows a failed run's steps, what it never reached, and the prompt to fix it", async () => {
    const details = await readFailedRun(B, "bad1", "bad1-search", NOW);
    expect(details!.boxes.map((box) => [box.name, box.state])).toEqual([["claude-x", "ran"], ["search", "failed"], ["send_reply", "never"]]);
    expect(details!.reason).toBe("no answer after 4.0 s");
    expect(details!.prompt).toContain("search");
  });
});
