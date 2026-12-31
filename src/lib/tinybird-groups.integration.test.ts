// @vitest-environment node
// Runs the session and user queries against a real ClickHouse. Skipped unless CLICKHOUSE_URL is set:
//   CLICKHOUSE_URL=http://127.0.0.1:8123 npx vitest run src/lib/tinybird-groups.integration.test.ts
import { beforeAll, describe, expect, it } from "vitest";
import { groupDetail, listGroups } from "./tinybird-groups";
import { parseGroupFilters } from "./group-filters";
import { traceGroupComparison, traceAgentPaths, traceActivity, getRunSummary, costBreakdown, deleteRunAnalytics, findSubjectErrorGroups, findSubjectRuns, getCostByUser, getSpansForRun, ingestSpanRows, getDailyCosts, listTraces, traceAgentMap, traceAgentTable, traceFacets, traceHistogram, traceStats, traceSteps, traceErrorGroups, traceTopicInputs, errorGroupLimit, ERROR_GROUP_MAX_LIMIT } from "./tinybird";
import { parseTraceFilters } from "./trace-filters";
import { suggestGroupFix } from "./error-group-fix";
import { traceCsv } from "./trace-csv";
import { groupCsv } from "@/components/dashboard/groups/group-explorer";
import { encodeValues } from "@/components/dashboard/tracing/facet-filter";
import { stackSeries } from "./cost-breakdown";

const url = process.env.CLICKHOUSE_URL;
if (url && (!["127.0.0.1", "localhost"].includes(new URL(url).hostname) || process.env.CLICKHOUSE_DATABASE !== "uncoil_preview")) {
  throw new Error("Use a disposable local ClickHouse and explicitly set CLICKHOUSE_DATABASE=uncoil_preview");
}
const NOW = Date.now();
const P = "proj_groups_test";

async function run(sql: string) {
  const res = await fetch(`${url}/?database=${process.env.CLICKHOUSE_DATABASE ?? "uncoil"}`, { method: "POST", headers: { Authorization: `Basic ${Buffer.from(`${process.env.CLICKHOUSE_USER}:${process.env.CLICKHOUSE_PASSWORD}`).toString("base64")}` }, body: sql });
  if (!res.ok) throw new Error(await res.text());
}
const ts = (minutesAgo: number) => `toDateTime(${Math.floor((NOW - minutesAgo * 60_000) / 1000)})`;
const esc = (value: string) => value.replace(/\\/g, "\\\\").replace(/'/g, "\\'");

type Step = { run: string; session: string; user: string; env?: string; type?: string; cost: number; model?: string; at: number; err?: string; tin?: number; tout?: number; name?: string; parent?: string; metadata?: string; tool?: string; tags?: string[] };
async function insert(steps: Step[], project = P) {
  const values = steps.map((s, i) => `('${esc(`${s.run}-${i}`)}','${esc(s.run)}','${project}','${s.type ?? "llm"}','in','out',100,${s.cost},'${s.model ?? "gpt-x"}','${esc(s.tool ?? '')}','${esc(s.parent ?? '')}','${esc(s.session)}','${esc(s.user)}','${s.env ?? "prod"}','',[${(s.tags ?? []).map((t) => `'${esc(t)}'`).join(",")}],'${esc(s.name ?? 'agent')}','${esc(s.metadata ?? '{}')}',${s.tin ?? 10},${s.tout ?? 5},'${s.err ? "Boom" : ""}',${ts(s.at)})`).join(",");
  await run(`INSERT INTO spans (spanId,runId,projectId,spanType,input,output,latencyMs,costUsd,modelId,toolName,parentSpanId,sessionId,endUserId,environment,release,tags,traceName,metadata,inputTokens,outputTokens,errorType,createdAt) VALUES ${values}`);
}

describe.skipIf(!url)("sessions and users against ClickHouse", () => {
  beforeAll(async () => {
    await run(`ALTER TABLE spans DELETE WHERE projectId IN ('${P}','other_project') SETTINGS mutations_sync = 2`);
    await insert([
      { run: "r1", session: "s1", user: "anna", cost: 0.5, at: 50 },
      { run: "r1", session: "s1", user: "anna", cost: 0.25, at: 49 },
      { run: "r2", session: "s1", user: "anna", cost: 0.25, at: 40, err: "x" },
      { run: "r3", session: "s2", user: "anna", cost: 1, at: 30, env: "staging" },
      { run: "r4", session: "s3", user: "bo", cost: 2, at: 20, model: "claude-x" },
      { run: "r5", session: "s4,odd'id", user: "bo", cost: 0.1, at: 10, err: "x" },
      { run: "r6", session: "", user: "cy", cost: 9, at: 5 },
      { run: "r7", session: "s9", user: "", cost: 9, at: 5 },
      { run: "r8", session: "s1", user: "anna", cost: 3, at: 60 * 24 * 40 },
    ]);
    await insert([{ run: "x1", session: "s1", user: "anna", cost: 100, at: 5 }], "other_project");
  });
  it("names the step a killed agent hung in, and drops the note once that step ends", async () => {
    const project = "proj_unfinished_test";
    await run(`ALTER TABLE spans DELETE WHERE projectId = '${project}' SETTINGS mutations_sync = 2`);
    const row = (runId: string, spanId: string, spanType: string, minutesAgo: number, more = {}) => ({
      runId, spanId, spanType, projectId: project, input: "", output: "", latencyMs: 1000, costUsd: 0, modelId: "", toolName: spanId, parentSpanId: "root",
      metadata: {}, createdAt: new Date(NOW - minutesAgo * 60_000).toISOString(), ...more,
    }) as Parameters<typeof ingestSpanRows>[0][number];
    const note = (runId: string, minutesAgo: number) => row(runId, "hung:unfinished", "unfinished", minutesAgo);
    await ingestSpanRows([
      row("killed", "plan", "llm", 21), note("killed", 20),
      note("killed-first-step", 20),
      row("killed-after-error", "search", "tool", 21, { errorType: "Boom" }), note("killed-after-error", 20),
      row("still-going", "plan", "llm", 2), note("still-going", 1),
      row("slow", "plan", "llm", 21), note("slow", 20), row("slow", "hung", "tool", 20), row("slow", "root", "run_end", 21, { parentSpanId: "" }),
      row("other-sender", "plan", "llm", 21),
    ]);
    const { rows } = await listTraces(project, parseTraceFilters(new URLSearchParams({ range: "24h" })));
    const seen = Object.fromEntries(rows.map((t) => [t.runId, [Number(t.unfinished), Number(t.running), Number(t.recovered), t.errorCount, t.spanCount]]));
    expect(seen).toEqual({
      killed: [1, 0, 0, 0, 1], "killed-first-step": [1, 0, 0, 0, 0], "killed-after-error": [1, 0, 0, 1, 1],
      "still-going": [0, 1, 0, 0, 1], slow: [0, 0, 0, 0, 3], "other-sender": [0, 0, 0, 0, 1],
    });
    expect((await getSpansForRun("killed", project)).map((span) => span.spanId)).toEqual(["plan", "hung:unfinished"]);
    expect((await getSpansForRun("slow", project)).map((span) => span.spanId).sort()).toEqual(["hung", "plan", "root"]);
    // Pages that list or count steps show the note of a step that is still open, and not the one of a step that ended.
    const range = { fromMs: NOW - 86_400_000, toMs: NOW };
    const noted = ["killed", "killed-after-error", "killed-first-step", "still-going"];
    expect((await traceSteps(project, range)).rows.filter((step) => step.type === "unfinished").map((step) => step.runId).sort()).toEqual(noted);
    expect((await traceFacets(project, range)).spanType).toContainEqual({ value: "unfinished", traces: noted.length });
    expect((await traceAgentMap(project, range)).nodes.find((node) => node.kind === "unfinished")?.count).toBe(noted.length);
    expect((await traceAgentPaths(project, range)).paths.filter((path) => path.steps.includes("unfinished:hung:unfinished"))).toHaveLength(3);
  });
  it("shows a chat by the customer's newest message, however the app passes the messages", async () => {
    const project = "proj_chat_preview_test";
    await run(`ALTER TABLE spans DELETE WHERE projectId = '${project}' SETTINGS mutations_sync = 2`);
    const chat = [{ role: "system", content: "Be kind" }, { role: "user", content: "Where is A1?" }, { role: "assistant", content: "On its way" }, { role: "user", content: 'It says "lost"\nI want a refund ☕ {now}' }];
    const newest = chat[3].content;
    const asParts = chat.map((m) => ({ role: m.role, content: [{ type: "text", text: m.content }] }));
    const long = JSON.stringify([...chat.slice(0, 2), { role: "assistant", content: "x".repeat(400) }]);
    const inputs: Record<string, [string, string]> = {
      list: [JSON.stringify(chat), newest],
      "with a prompt": [JSON.stringify([chat, "You are the support agent"]), newest],
      "python arguments": [JSON.stringify({ args: [chat], kwargs: {} }, null, 1), newest],
      "text parts": [JSON.stringify({ messages: asParts }), newest],
      "tool result last": [JSON.stringify([...asParts, { role: "user", content: [{ type: "tool_result", tool_use_id: "t", content: "ok" }] }]), newest],
      "image first": [JSON.stringify([chat[1], { role: "user", content: [{ type: "image_url", image_url: { url: "x" } }, { type: "text", text: "Is this broken?" }] }]), "Is this broken?"],
      "other key order": [JSON.stringify([chat[1], { content: [{ text: "New", type: "text" }], name: "bob", role: "user" }]), "New"],
      "ui metadata": [JSON.stringify([chat[1], { role: "user", metadata: {}, parts: [{ type: "file", url: "x" }, { type: "text", text: "New" }] }]), "New"],
      "tool result and text": [JSON.stringify([chat[1], { role: "user", content: [{ type: "tool_result", tool_use_id: "t", content: "ok" }, { type: "text", text: "New" }] }]), "New"],
      gemini: [JSON.stringify({ contents: [{ role: "user", parts: [{ text: "Hallo" }] }] }), "Hallo"],
      langchain: [JSON.stringify({ messages: [{ content: "Hi", type: "human" }, { content: "Yes?", type: "ai" }, { content: "Refund", type: "human" }] }), "Refund"],
      "example in another argument": [JSON.stringify({ args: [chat], kwargs: { examples: [{ role: "user", content: "EXAMPLE" }] } }), newest],
      "history and a new question": [JSON.stringify([chat.slice(0, 3), "NEW"]), JSON.stringify([chat.slice(0, 3), "NEW"])],
      "history and a new input": [JSON.stringify({ messages: chat.slice(0, 3), input: "NEW" }), JSON.stringify({ messages: chat.slice(0, 3), input: "NEW" })],
      "tool call last": [JSON.stringify([...chat, { role: "assistant", content: "Let me look", tool_calls: [{ id: "t" }] }, { role: "tool", content: "ok" }]), newest],
      "other role name": [JSON.stringify([...chat.slice(0, 2), { role: "Human", content: "New" }]), "New"],
      "blank newest message": [JSON.stringify([chat[1], { role: "user", content: " \n " }]), JSON.stringify([chat[1], { role: "user", content: " \n " }])],
      "only an image": [JSON.stringify([chat[1], { role: "user", content: [{ type: "image", source: {} }] }]), JSON.stringify([chat[1], { role: "user", content: [{ type: "image", source: {} }] }])],
      "ui parts": [JSON.stringify([{ id: "m1", role: "user", parts: [{ type: "text", text: "Hello" }] }]), "Hello"],
      "quoted chat": [JSON.stringify([{ role: "user", content: 'My log: {"role":"user","content":"old"}' }]), 'My log: {"role":"user","content":"old"}'],
      "plain text": ['Explain "role":"user","content":"x" to me', 'Explain "role":"user","content":"x" to me'],
      "other json": ['{"orderId":"A1"}', '{"orderId":"A1"}'],
      "no user message": ['[{"role":"assistant","content":"Hi"}]', '[{"role":"assistant","content":"Hi"}]'],
      "cut short": [`${long.slice(0, 300)}… [truncated 200 chars]`, long.slice(0, 280)],
    };
    await run(`INSERT INTO spans (spanId,runId,projectId,spanType,input,output,sessionId,createdAt) VALUES ${Object.entries(inputs).map(([id, [input]]) => `('${id}','${id}','${project}','run_end','${esc(input)}','ok','chat',${ts(5)})`).join(",")}`);
    const { rows } = await listTraces(project, parseTraceFilters(new URLSearchParams({ range: "1h" })));
    expect(Object.fromEntries(rows.map((row) => [row.runId, row.inputPreview]))).toEqual(Object.fromEntries(Object.entries(inputs).map(([id, [, shown]]) => [id, shown])));
  });

  it("counts a cause once, whether or not the phone agent claimed it had worked", async () => {
    const project = "proj_one_cause_test";
    await run(`ALTER TABLE spans DELETE WHERE projectId = '${project}' SETTINGS mutations_sync = 2`);
    const messages = ["Calendar token expired", "Calendar token expired. It never went through.", "Calendar token expired. The agent told the caller it was done.", "Slot taken. It never went through."];
    await insert(messages.map((err, i) => ({ run: `c${i}`, session: "", user: "", cost: 0, at: [2, 3, 5, 6][i], type: "error", tool: "book_slot", err })), project);
    for (const [i, message] of messages.entries()) await run(`ALTER TABLE spans UPDATE errorMessage = '${message}' WHERE projectId = '${project}' AND runId = 'c${i}' SETTINGS mutations_sync = 2`);
    const { groups, total } = await traceErrorGroups(project, parseTraceFilters(new URLSearchParams({ from: String(NOW - 86_400_000), to: String(NOW + 60_000) }), NOW));
    expect(total).toBe(2);
    expect(groups.map((group) => group.traces)).toEqual([3, 1]);
    // The newest calls made no claim, but one caller still believes it is booked.
    expect(groups[0]).toMatchObject({ sampleRunId: "c2", sample: messages[2] });
    expect(suggestGroupFix(groups[0])?.fix).toContain("Contact each affected caller");
  });

  it("keeps what the agent claimed when the reason before it is long", async () => {
    const project = "proj_long_reason_test";
    await run(`ALTER TABLE spans DELETE WHERE projectId = '${project}' SETTINGS mutations_sync = 2`);
    const message = `${"The calendar did not answer ".repeat(12).slice(0, 290)}. The agent told the caller it was done.`;
    await insert([{ run: "l1", session: "", user: "", cost: 0, at: 2, type: "error", tool: "book_slot", err: "x" }], project);
    await run(`ALTER TABLE spans UPDATE errorMessage = '${message}' WHERE projectId = '${project}' SETTINGS mutations_sync = 2`);
    const { groups } = await traceErrorGroups(project, parseTraceFilters(new URLSearchParams({ from: String(NOW - 86_400_000), to: String(NOW + 60_000) }), NOW));
    expect(groups[0]!.sample.length).toBeLessThanOrEqual(300);
    expect(suggestGroupFix(groups[0])?.fix).toContain("Contact each affected caller");
  });

  it("finds every run of one session or one user for a deletion, counting all steps of those runs", async () => {
    const project = "proj_erase_test";
    await run(`ALTER TABLE spans DELETE WHERE projectId = '${project}' SETTINGS mutations_sync = 2`);
    await insert([
      { run: "a1", session: "s1", user: "anna", cost: 0, at: 5 },
      { run: "a1", session: "", user: "", cost: 0, at: 5 },
      { run: "a2", session: "s1", user: "bo", cost: 0.25, at: 5, tags: ["b"], name: "Booking" },
      { run: "a3", session: "s2", user: "anna", cost: 0, at: 15, err: "x" },
      { run: "a4", session: "", user: "anna", cost: 0, at: 5 },
      { run: "a5", session: "s3", user: "cy", cost: 0, at: 5 },
    ], project);
    const ids = async (kind: "session" | "endUser" | "run", values: string[]) => {
      const found = await findSubjectRuns(project, { kind, values });
      return { runs: found.runs.map((r) => `${r.runId}:${r.steps}:${r.subjects.sort().join("+")}`), recent: found.runs.map((r) => r.recent), empty: found.sessionIds.sort(), shared: found.sharedSessions };
    };
    expect(await ids("session", ["s1"])).toEqual({ runs: ["a1:2:s1", "a2:1:s1"], recent: [true, true], empty: ["s1"], shared: [] });
    // Bo's run is in the same session as one of Anna's, so the session stays with only Bo's run in it.
    expect(await ids("endUser", ["anna"])).toEqual({
      runs: ["a1:2:anna", "a3:1:anna", "a4:1:anna"], recent: [true, false, true], empty: ["s2"],
      shared: [{ sessionId: "s1", endUserId: "bo", traceName: "Booking", tags: ["b"], traceCount: 1, spanCount: 1, totalCostUsd: 0.25 }],
    });
    expect((await ids("endUser", ["anna", "cy"])).runs).toEqual(["a1:2:anna", "a3:1:anna", "a4:1:anna", "a5:1:cy"]);
    expect(await ids("run", ["a1"])).toMatchObject({ runs: ["a1:2:a1"], empty: [], shared: [{ sessionId: "s1", endUserId: "bo", spanCount: 1 }] });
    expect(await ids("session", ["nobody"])).toEqual({ runs: [], recent: [], empty: [], shared: [] });

    const errors = await findSubjectErrorGroups(project, { kind: "endUser", values: ["anna"] });
    expect(errors).toHaveLength(1);
    const groups = (await traceErrorGroups(project, parseTraceFilters(new URLSearchParams({ from: String(NOW - 86_400_000), to: String(NOW) }), NOW))).groups;
    expect(groups.map((group) => group.id)).toContain(errors[0]);
  });
  it("deletes only the listed runs from storage: not a longer id, not another project", async () => {
    const [project, other] = ["proj_erase_test2", "proj_erase_other"];
    await run(`ALTER TABLE spans DELETE WHERE projectId IN ('${project}','${other}') SETTINGS mutations_sync = 2`);
    const steps = [{ run: "b1", session: "s1", user: "u1", cost: 0, at: 5 }, { run: "b10", session: "s10", user: "u10", cost: 0, at: 5 }, { run: "b2", session: "s1 ", user: "U1", cost: 0, at: 5 }];
    await insert(steps, project);
    await insert(steps, other);
    const found = await findSubjectRuns(project, { kind: "endUser", values: ["u1"] });
    await deleteRunAnalytics(project, found.runs.map((r) => r.runId));
    // No waiting: the deletion has finished when it returns.
    const left = async (p: string) => (await findSubjectRuns(p, { kind: "endUser", values: ["u1", "u10", "U1"] })).runs.map((r) => r.runId);
    expect(await left(project)).toEqual(["b10", "b2"]);
    expect(await left(other)).toEqual(["b1", "b10", "b2"]);
  });

  const filters = (extra: Record<string, string> = {}) => parseGroupFilters(new URLSearchParams({ from: String(NOW - 90 * 86_400_000), to: String(NOW), ...extra }), NOW);

  it("groups steps into sessions, ignoring steps with no session id and other projects", async () => {
    const { rows, total, stats } = await listGroups(P, "session", filters({ sort: "id", dir: "asc" }));
    expect(rows.map((r) => r.id)).toEqual(["s1", "s2", "s3", "s4,odd'id", "s9"]);
    expect(total).toBe(5);
    const s1 = rows[0]!;
    expect(s1).toMatchObject({ runs: 3, spanCount: 4, failedRuns: 1, others: 1, other: "anna" });
    expect(s1.totalCostUsd).toBeCloseTo(4, 5);
    expect(s1.inputTokens).toBe(40);
    expect(stats).toMatchObject({ groups: 5, runs: 7, failedRuns: 2, groupsWithErrors: 2 });
    expect(stats.totalCostUsd).toBeCloseTo(4 + 1 + 2 + 0.1 + 9, 5);
  });

  it("groups steps into users and counts their sessions", async () => {
    const { rows } = await listGroups(P, "user", filters({ sort: "totalCostUsd", dir: "desc" }));
    expect(rows.map((r) => r.id)).toEqual(["cy", "anna", "bo"]);
    expect(rows[0]).toMatchObject({ id: "cy", others: 0, other: "" });
    expect(rows[1]).toMatchObject({ id: "anna", others: 2, runs: 4 });
    expect(rows[2]).toMatchObject({ id: "bo", others: 2, topModel: "claude-x" });
  });

  it("the time range limits what is counted", async () => {
    const recent = await listGroups(P, "session", parseGroupFilters(new URLSearchParams({ from: String(NOW - 120 * 60_000), to: String(NOW) }), NOW));
    expect(recent.rows.find((r) => r.id === "s1")).toMatchObject({ runs: 2, spanCount: 3 });
  });

  it("status, environment and search filters apply to the list, the totals and the environments list together", async () => {
    const failing = await listGroups(P, "session", filters({ status: "error" }));
    expect(failing.rows.map((r) => r.id).sort()).toEqual(["s1", "s4,odd'id"]);
    expect(failing.stats.groups).toBe(2);
    const healthy = await listGroups(P, "session", filters({ status: "healthy" }));
    expect(healthy.rows.map((r) => r.id).sort()).toEqual(["s2", "s3", "s9"]);
    const staging = await listGroups(P, "session", filters({ environment: "staging" }));
    expect(staging.rows.map((r) => r.id)).toEqual(["s2"]);
    expect(staging.environments.map((e) => e.value).sort()).toEqual(["prod", "staging"]);
    const byUser = await listGroups(P, "session", filters({ q: "BO" }));
    expect(byUser.rows.map((r) => r.id).sort()).toEqual(["s3", "s4,odd'id"]);
  });

  it("paging and sorting are stable", async () => {
    const first = await listGroups(P, "session", filters({ sort: "totalCostUsd", dir: "desc", pageSize: "10" }));
    expect(first.rows.map((r) => r.id)).toEqual(["s9", "s1", "s3", "s2", "s4,odd'id"]);
    const paged = await listGroups(P, "session", { ...filters({ sort: "id", dir: "asc" }), pageSize: 2, page: 1 });
    expect(paged.rows.map((r) => r.id)).toEqual(["s3", "s4,odd'id"]);
    expect(paged.total).toBe(5);
  });

  it("quotes in ids and search text cannot break the query", async () => {
    const odd = await listGroups(P, "session", filters({ q: "x' OR 1=1 --" }));
    expect(odd.rows).toEqual([]);
    const detail = await groupDetail(P, "session", "s4,odd'id", NOW);
    expect(detail.row?.runs).toBe(1);
  });

  it("detail returns one group over 90 days plus its siblings", async () => {
    const user = await groupDetail(P, "user", "anna", NOW);
    expect(user.row).toMatchObject({ id: "anna", runs: 4, others: 2 });
    expect(user.siblings.map((s) => s.id)).toEqual(["s2", "s1"]);
    const missing = await groupDetail(P, "user", "nobody", NOW);
    expect(missing.row).toBeNull();
    expect(missing.siblings).toEqual([]);
  });

  it("reads each failed run's error for topics from its deepest failed step", async () => {
    const project = "proj_topic_errors";
    await run(`ALTER TABLE spans DELETE WHERE projectId = '${project}' SETTINGS mutations_sync = 2`);
    const row = (id: string, runId: string, parent: string, type: string, message: string, minutesAgo: number) =>
      `('${id}','${runId}','${project}','llm','in','${parent}','${type}','${message}',${ts(minutesAgo)})`;
    await run(`INSERT INTO spans (spanId,runId,projectId,spanType,input,parentSpanId,errorType,errorMessage,createdAt) VALUES ${[
      row("a", "nested", "", "Error", "Agent gave up", 9), row("b", "nested", "a", "Error", "Order not found", 8),
      // The wrapper step is written last but its child is where the run broke.
      row("c", "late-parent", "", "Error", "Agent gave up", 3), row("d", "late-parent", "c", "Error", "Card declined", 4),
      row("e", "type-only", "", "TimeoutError", "", 5), row("f", "clean", "", "", "", 2),
      row("g", "trace", "", "ValueError", `Traceback (most recent call last):\\n${"  frame\\n".repeat(600)}ValueError: no rooms\\n`, 6),
      row("h", "long", "", "Error", `Rejected ${"word ".repeat(797)}for jane.doe@example.com ${"word ".repeat(900)}`, 7),
    ].join(",")}`);
    const { traces } = await traceTopicInputs(project, parseTraceFilters(new URLSearchParams({ from: String(NOW - 3_600_000), to: String(NOW) })), { errors: true });
    const errors = Object.fromEntries(traces.map((t) => [t.runId, t.errorMessage]));
    expect(errors).toMatchObject({ nested: "Order not found", "late-parent": "Card declined", "type-only": "TimeoutError", clean: undefined, trace: expect.stringContaining("ValueError: no rooms") });
    // The limit falls inside the address, so none of it is kept.
    expect(errors.long).not.toContain("jane");
  });

  it("reads topic errors for as many runs and as long ids as a project can have", async () => {
    const project = "proj_topic_long_ids";
    await run(`ALTER TABLE spans DELETE WHERE projectId = '${project}' SETTINGS mutations_sync = 2`);
    await run(`INSERT INTO spans (spanId,runId,projectId,spanType,input,errorType,errorMessage,createdAt)
      SELECT 's', concat(leftPad(toString(number), 20, '0'), repeat('a', 180)), '${project}', 'llm', 'in', 'Error', 'no rooms', ${ts(5)} FROM numbers(2000)`);
    const { traces } = await traceTopicInputs(project, parseTraceFilters(new URLSearchParams({ from: String(NOW - 3_600_000), to: String(NOW) })), { errors: true });
    expect(traces.filter((t) => t.errorMessage === "no rooms")).toHaveLength(2000);
  });
});

describe.skipIf(!url)("the end of an OpenTelemetry run against ClickHouse", () => {
  it("gives the root back the second that whole-second start times lose", async () => {
    const project = "otel_end_fixture";
    const second = Math.floor(NOW / 1000) - 30;
    await run(`ALTER TABLE spans DELETE WHERE projectId = '${project}' SETTINGS mutations_sync = 2`);
    // The root really runs from .900 to 4.900 and the tool inside it fails at 4.600, stored as 4.000 and 4.500.
    const steps = ["otel_t1", "sdk-run"].flatMap((runId) => [
      `('${runId}-root','${runId}','${project}','run_end',4000,'',toDateTime(${second}))`,
      `('${runId}-tool','${runId}','${project}','error',500,'${runId}-root',toDateTime(${second + 4}))`,
    ]);
    await run(`INSERT INTO spans (spanId,runId,projectId,spanType,latencyMs,parentSpanId,createdAt) VALUES ${steps.join(",")}`);

    const failed = await listTraces(project, parseTraceFilters(new URLSearchParams({ from: String(NOW - 3600_000), to: String(NOW), failedOnly: "1" }), NOW));
    // A run from our SDKs keeps its result.
    expect(failed.rows.map((row) => row.runId)).toEqual(["sdk-run"]);
  });
});

describe.skipIf(!url)("terminal outcomes against ClickHouse", () => {
  const project = "outcome_fixture";
  const second = Math.floor(NOW / 1000);
  const groupFilters = (extra: Record<string, string> = {}) => parseGroupFilters(new URLSearchParams({
    from: String((second - 3600) * 1000), to: String((second + 1) * 1000), ...extra,
  }), (second + 1) * 1000);
  const traceFilters = (extra: Record<string, string> = {}) => parseTraceFilters(new URLSearchParams({
    from: String((second - 3600) * 1000), to: String((second + 1) * 1000), sessionId: "mixed", ...extra,
  }), (second + 1) * 1000);

  beforeAll(async () => {
    await run("ALTER TABLE spans DELETE WHERE projectId IN ('outcome_fixture', 'outcome_other', 'outcome_aux') SETTINGS mutations_sync = 2");
    const rows: string[] = [];
    function step(id: string, runId: string, type: string, parent: string, latency: number, session = "mixed", user = "a", at = second - 30, p = project, err = "") {
      rows.push(`('${id}','${runId}','${p}','${type}','in','out',${latency},0.5,'model','tool','${parent}','${session}','${user}','prod','',[],'agent','{}',10,5,'${err}',toDateTime(${at}))`);
    }
    step("f1root", "f1", "error", "", 900);
    step("f1child", "f1", "error", "f1root", 50);
    step("f2ok", "f2", "tool", "f2root", 50, "mixed", "b");
    step("f2root", "f2", "error", "", 900, "mixed", "b");
    step("r1err", "r1", "error", "r1root", 50);
    step("r1end", "r1", "run_end", "", 900);
    step("r2err", "r2", "error", "r2root", 50);
    step("r2end", "r2", "run_end", "", 900);
    step("clean", "clean", "run_end", "", 100);
    step("onlyerr", "only", "error", "root", 50, "recovered", "");
    step("onlyend", "only", "run_end", "", 900, "recovered", "");
    step("otherend", "f1", "run_end", "", 999, "else", "a", second - 30, "outcome_other");
    step("outsideend", "f1", "run_end", "", 999, "mixed", "a", second + 7200);
    step("auxerr", "auxfail", "tool", "auxroot", 50, "aux", "", second - 30, "outcome_aux", "Timeout");
    step("auxroot", "auxfail", "llm", "", 900, "aux", "needle", second - 30, "outcome_aux");
    step("auxrecovererr", "auxrecover", "error", "auxrecoverroot", 50, "aux", "", second - 30, "outcome_aux");
    step("auxrecoverend", "auxrecover", "run_end", "", 900, "aux", "", second - 30, "outcome_aux");
    step("auxeval", "auxeval", "error", "", 900, "eval", "eval-user", second - 30, "outcome_aux");
    rows[rows.length - 1] = rows[rows.length - 1].replace("'{}'", `'${JSON.stringify({ eval: true })}'`);
    await run(`INSERT INTO spans (spanId,runId,projectId,spanType,input,output,latencyMs,costUsd,modelId,toolName,parentSpanId,sessionId,endUserId,environment,release,tags,traceName,metadata,inputTokens,outputTokens,errorType,createdAt) VALUES ${rows.join(",")}`);
  });

  it("counts terminal failures once and keeps recovered errors available for investigation", async () => {
    const list = await listGroups(project, "session", groupFilters());
    expect(list.rows.find((r) => r.id === "mixed")).toMatchObject({ runs: 5, failedRuns: 2, others: 2 });
    expect(list.stats).toMatchObject({ groups: 2, runs: 6, failedRuns: 2, groupsWithErrors: 1 });
    expect(list.rows.find((r) => r.id === "mixed")).toMatchObject({ spanCount: 9, inputTokens: 90, outputTokens: 45, totalCostUsd: 4.5 });
    const detail = await groupDetail(project, "session", "mixed", (second + 1) * 1000);
    expect(detail.row).toMatchObject({ runs: 5, failedRuns: 2 });
    expect(detail.siblings.map((r) => [r.id, r.failedRuns]).sort()).toEqual([["a", 1], ["b", 1]]);
    const healthy = await listGroups(project, "session", groupFilters({ status: "healthy" }));
    expect(healthy.rows.map((r) => r.id)).toEqual(["recovered"]);
    const failed = await listGroups(project, "session", groupFilters({ status: "error", q: "mixed" }));
    expect(failed.rows.map((r) => r.id)).toEqual(["mixed"]);
    const users = await listGroups(project, "user", groupFilters());
    expect(users.untagged).toMatchObject({ runs: 1, failedRuns: 0 });
    const agent = await traceAgentTable(project, traceFilters());
    expect(agent[0]).toMatchObject({ runs: 5, failedRuns: 2 });
    for (const sort of ["startedAt", "name"]) {
      const failedTraces = await listTraces(project, traceFilters({ failedOnly: "1", sort }));
      expect(failedTraces.total).toBe(2);
      expect(failedTraces.rows.map((r) => r.runId).sort()).toEqual(["f1", "f2"]);
      const csv = traceCsv(["traceId"], failedTraces.rows);
      expect(csv).toContain('"f1"');
      expect(csv).toContain('"f2"');
      expect(csv).not.toContain('"r1"');
      const broad = await listTraces(project, traceFilters({ status: "error", sort }));
      expect(broad.total).toBe(4);
      expect(broad.rows.map((r) => r.runId).sort()).toEqual(["f1", "f2", "r1", "r2"]);
    }
  });

  it("handles missing users, incomplete terminal events, evals and child-only matches", async () => {
    const list = await listGroups("outcome_aux", "session", groupFilters());
    expect(list.rows).toMatchObject([{ id: "aux", runs: 2, failedRuns: 1 }]);
    const searched = await listGroups("outcome_aux", "session", groupFilters({ q: "needle", status: "error" }));
    expect(searched.rows).toMatchObject([{ id: "aux", runs: 1, failedRuns: 1 }]);
    const withEvals = await listGroups("outcome_aux", "session", groupFilters({ evals: "1", sort: "id", dir: "asc" }));
    expect(withEvals.rows.map((r) => [r.id, r.failedRuns])).toEqual([["aux", 1], ["eval", 1]]);
    // auxfail's root step names the user "needle", so only auxrecover has no user.
    const users = await listGroups("outcome_aux", "user", groupFilters());
    expect(users.untagged).toMatchObject({ runs: 1, failedRuns: 0 });
  });
});

describe.skipIf(!url)("investigation names against ClickHouse", () => {
  const project = "investigation_fixture";
  const literal = "alpha, O'Brien 50% 日本";
  const second = Math.floor(NOW / 1000);
  const groupFilters = (extra: Record<string, string> = {}) => parseGroupFilters(new URLSearchParams({
    from: String((second - 3600) * 1000), to: String((second + 1) * 1000), sort: "id", dir: "asc", ...extra,
  }), (second + 1) * 1000);
  beforeAll(async () => {
    await run("ALTER TABLE spans DELETE WHERE projectId IN ('investigation_fixture', 'investigation_other') SETTINGS mutations_sync = 2");
    await insert([
      { run: "a1", session: "S1", user: "u", name: "alpha", cost: 1, at: 20 },
      { run: "a1", session: "S1", user: "u", name: "", parent: "a1-0", cost: 2, at: 20, tin: 20, tout: 7 },
      { run: "b1", session: "S1", user: "u", name: "beta", cost: 8, at: 19 },
      { run: "a2", session: "S2", user: "v", name: "alpha", cost: 4, at: 18 },
      { run: "b3", session: "S3", user: "w", name: "beta", cost: 16, at: 17 },
      { run: "literal", session: "S4", user: "z", name: literal, cost: 32, at: 16 },
      { run: "eval", session: "SE", user: "e", name: "alpha", cost: 64, at: 15, metadata: '{"eval":true}' },
      { run: "old", session: "old", user: "u", name: "alpha", cost: 100, at: 120 },
    ], project);
    await insert([{ run: "foreign", session: "foreign", user: "x", name: "alpha", cost: 100, at: 10 }], "investigation_other");
  });
  it("keeps complete matching runs and excludes other runs before grouping", async () => {
    const alpha = await listGroups(project, "session", groupFilters({ traceName: "alpha" }));
    expect(alpha.rows.map((r) => r.id)).toEqual(["S1", "S2"]);
    expect(alpha.stats).toMatchObject({ groups: 2, runs: 2, totalCostUsd: 7, tokens: 57 });
    expect(alpha.rows[0]).toMatchObject({ runs: 1, spanCount: 2, totalCostUsd: 3, inputTokens: 30, outputTokens: 12 });
    const both = await listGroups(project, "session", groupFilters({ traceName: "alpha,beta" }));
    expect(both.rows.map((r) => r.id)).toEqual(["S1", "S2", "S3"]);
    expect(both.stats).toMatchObject({ groups: 3, runs: 4, totalCostUsd: 31 });
    const excluded = await listGroups(project, "session", groupFilters({ traceName: "alpha,beta", not_traceName: "beta" }));
    expect(excluded.rows.map((r) => r.id)).toEqual(["S1", "S2"]);
    expect(excluded.stats).toMatchObject({ runs: 2, totalCostUsd: 7 });
    const none = await listGroups(project, "session", groupFilters({ traceName: "missing" }));
    expect(none.rows).toEqual([]);
    expect(none.stats).toMatchObject({ groups: 0, runs: 0, totalCostUsd: 0, tokens: 0 });
    const named = await listGroups(project, "session", groupFilters({ traceName: encodeURIComponent(literal) }));
    expect(named.rows.map((r) => r.id)).toEqual(["S4"]);
    const combined = await listGroups(project, "session", groupFilters({ traceName: "alpha,beta", not_traceName: "beta", q: "u", environment: "prod", sort: "totalCostUsd", dir: "desc", pageSize: "10" }));
    expect(combined.rows.map((r) => r.id)).toEqual(["S1"]);
    expect(combined.environments).toEqual([{ value: "prod", groups: 1 }]);
    const page = await listGroups(project, "session", { ...groupFilters({ traceName: "alpha,beta", sort: "totalCostUsd", dir: "desc" }), pageSize: 1, page: 1 });
    expect(page.rows.map((r) => r.id)).toEqual(["S1"]);
    expect(page.total).toBe(3);
    const csv = groupCsv("session", excluded.rows);
    expect(csv).toContain('"S1"');
    expect(csv).toContain('"S2"');
    expect(csv).not.toContain('"S3"');
    const shown = await listGroups(project, "session", groupFilters({ traceName: "alpha", evals: "1" }));
    expect(shown.rows.map((r) => r.id)).toEqual(["S1", "S2", "SE"]);
    const unfiltered = await listGroups(project, "session", groupFilters());
    expect(unfiltered.total).toBe(4);
    const users = await listGroups(project, "user", groupFilters({ traceName: "missing" }));
    expect(users.total).toBe(5);
    const detail = await groupDetail(project, "session", "S1", (second + 1) * 1000);
    expect(detail.row).toMatchObject({ runs: 2, totalCostUsd: 11 });
  });
});

describe.skipIf(!url)("a span stored twice against ClickHouse", () => {
  const project = "duplicate_fixture";
  const second = Math.floor(NOW / 1000);
  const range = { from: String((second - 3600) * 1000), to: String((second + 1) * 1000) };
  beforeAll(async () => {
    await run(`ALTER TABLE spans DELETE WHERE projectId IN ('${project}', '${project}_error') SETTINGS mutations_sync = 2`);
    // An SDK replay after a crash, or a queue retry after the insert, stores the same span again.
    const first = { run: "d1", session: "ds", user: "u", cost: 1, at: 10, tin: 100, tout: 50 };
    await insert([first, { ...first, cost: 2, at: 9 }], project);
    await insert([first], project);
    const failed = { run: "e1", session: "es", user: "u", cost: 0, at: 10, err: "x", parent: "root" };
    await insert([failed], `${project}_error`);
    await insert([failed], `${project}_error`);
  });

  it("counts its cost, tokens and steps once", async () => {
    const traces = await listTraces(project, parseTraceFilters(new URLSearchParams(range), (second + 1) * 1000));
    expect(traces.rows).toMatchObject([{ runId: "d1", spanCount: 2, totalCostUsd: 3, inputTokens: 200, outputTokens: 100 }]);
    const stats = await traceStats(project, parseTraceFilters(new URLSearchParams(range), (second + 1) * 1000));
    expect(stats).toMatchObject({ traces: 1, totalCostUsd: 3, inputTokens: 200 });
    const sessions = await listGroups(project, "session", parseGroupFilters(new URLSearchParams(range), (second + 1) * 1000));
    expect(sessions.rows).toMatchObject([{ id: "ds", spanCount: 2, totalCostUsd: 3 }]);
    expect((await getDailyCosts(project, 1)).reduce((sum, day) => sum + day.totalCostUsd, 0)).toBe(3);
    const traceRange = parseTraceFilters(new URLSearchParams(range), (second + 1) * 1000);
    expect((await costBreakdown(project, traceRange)).totals).toMatchObject({ costUsd: 3, steps: 2, inputTokens: 200 });
    expect(await traceAgentTable(project, traceRange)).toMatchObject([{ name: "agent", runs: 1, costUsd: 3 }]);
    expect((await traceSteps(project, traceRange)).total).toBe(2);
    const user = await groupDetail(project, "user", "u", (second + 1) * 1000);
    expect(user.siblings).toMatchObject([{ id: "ds", totalCostUsd: 3 }]);
  });

  it("counts a failed step stored twice once in its error group", async () => {
    const { groups } = await traceErrorGroups(`${project}_error`, parseTraceFilters(new URLSearchParams(range), (second + 1) * 1000));
    expect(groups).toMatchObject([{ count: 1, traces: 1 }]);
  });
});

describe.skipIf(!url)("filtering by one end user against ClickHouse", () => {
  const project = "user_filter_fixture";
  const second = Math.floor(NOW / 1000);
  const end = (second + 1) * 1000;
  const range = { from: String(end - 30 * 86_400_000), to: String(end) };
  // The dashboard links encode the id twice, so a comma inside it survives the comma-separated filter list.
  const onlyUser = (id: string, extra: Record<string, string> = {}) => parseTraceFilters(new URLSearchParams({ ...range, endUserId: encodeURIComponent(id), ...extra }), end);
  beforeAll(async () => {
    await run(`ALTER TABLE spans DELETE WHERE projectId IN ('${project}', 'user_filter_other') SETTINGS mutations_sync = 2`);
    await insert([
      { run: "a1", session: "sa1", user: "anna", cost: 1, at: 30 },
      { run: "a1", session: "sa1", user: "anna", cost: 2, at: 29, parent: "a1-0" },
      { run: "a1", session: "sa1", user: "anna", cost: 3, at: 28, parent: "a1-0" },
      { run: "a2", session: "sa2", user: "anna", cost: 0.5, at: 20 },
      { run: "a2", session: "sa2", user: "anna", cost: 0.5, at: 19, err: "x", parent: "a2-3" },
      // OpenTelemetry apps often set enduser.id on the root span only; the run still belongs to anna.
      { run: "a3", session: "sa3", user: "anna", cost: 0, at: 15 },
      { run: "a3", session: "", user: "", cost: 4, at: 14, parent: "a3-5" },
      { run: "a3", session: "", user: "", cost: 4, at: 13, parent: "a3-5" },
      { run: "b1", session: "sb1", user: "anna2", cost: 10, at: 12 },
      { run: "c1", session: "sc1", user: "Anna", cost: 20, at: 11 },
      { run: "d1", session: "sd1", user: "o'neil, jr", cost: 30, at: 10 },
      { run: "e1", session: "se1", user: "", cost: 40, at: 9 },
      { run: "old", session: "sold", user: "anna", cost: 1000, at: 60 * 24 * 100 },
    ], project);
    await insert([{ run: "x1", session: "sa1", user: "anna", cost: 100, at: 5 }], "user_filter_other");
  });

  it("Tracing lists only that user's runs, with matching totals and counts", async () => {
    const traces = await listTraces(project, onlyUser("anna", { sort: "startedAt", dir: "asc" }));
    expect(traces.rows.map((row) => row.runId)).toEqual(["a1", "a2", "a3"]);
    expect(traces.total).toBe(3);
    expect(traces.rows.map((row) => row.totalCostUsd)).toEqual([6, 1, 8]);
    expect(await traceStats(project, onlyUser("anna"))).toMatchObject({ traces: 3, errors: 1, totalCostUsd: 15 });
    const facets = await traceFacets(project, onlyUser("anna"));
    expect(facets.endUserId?.find((item) => item.value === "anna")).toEqual({ value: "anna", traces: 3 });
    expect((await listTraces(project, onlyUser("o'neil, jr"))).rows.map((row) => row.runId)).toEqual(["d1"]);
    const others = await listTraces(project, parseTraceFilters(new URLSearchParams({ ...range, not_endUserId: "anna", sort: "startedAt", dir: "asc" }), end));
    expect(others.rows.map((row) => row.runId)).toEqual(["b1", "c1", "d1", "e1"]);
  });

  it("Costs adds up that user's whole runs", async () => {
    const costs = await costBreakdown(project, onlyUser("anna"));
    expect(costs.totals).toMatchObject({ costUsd: 15, traces: 3, steps: 8 });
    expect(costs.topTraces.map((row) => row.runId).sort()).toEqual(["a1", "a2", "a3"]);
    expect(costs.groups.user).toMatchObject([{ key: "anna", traces: 3, costUsd: 15 }]);
    const all = await costBreakdown(project, parseTraceFilters(new URLSearchParams(range), end));
    expect(all.groups.user.find((row) => row.key === "anna")).toMatchObject({ traces: 3, costUsd: 15 });
    expect(all.groups.session.find((row) => row.key === "sa3")).toMatchObject({ traces: 1, costUsd: 8 });
    expect((await getCostByUser(project, 30)).find((row) => row.endUserId === "anna")).toMatchObject({ totalCostUsd: 15, spanCount: 8 });
  });

  it("Users and the user page count the same runs and cost as Tracing", async () => {
    const users = await listGroups(project, "user", parseGroupFilters(new URLSearchParams({ ...range, sort: "id", dir: "asc" }), end));
    expect(users.rows.map((row) => row.id)).toEqual(["Anna", "anna", "anna2", "o'neil, jr"]);
    expect(users.rows[1]).toMatchObject({ runs: 3, failedRuns: 1, totalCostUsd: 15, spanCount: 8, others: 3 });
    // Only e1 has no user; anna's untagged child steps stay with anna's run.
    expect(users.untagged).toEqual({ runs: 1, failedRuns: 0, totalCostUsd: 40, unknownCostSteps: 0 });
    expect(users.stats.totalCostUsd + users.untagged!.totalCostUsd).toBeCloseTo(6 + 1 + 8 + 10 + 20 + 30 + 40, 5);
    const detail = await groupDetail(project, "user", "anna", end);
    expect(detail.row).toMatchObject({ runs: 3, failedRuns: 1, totalCostUsd: 15 });
    expect(detail.siblings.map((item) => item.id).sort()).toEqual(["sa1", "sa2", "sa3"]);
    expect(detail.siblings.find((item) => item.id === "sa3")).toMatchObject({ runs: 1, totalCostUsd: 8 });
  });
});

describe("error group limit", () => {
  it("keeps 20 by default and never goes past the cap", () => {
    expect(errorGroupLimit(undefined)).toBe(20);
    expect(errorGroupLimit(Number.NaN)).toBe(20);
    expect(errorGroupLimit(5)).toBe(20);
    expect(errorGroupLimit(50.9)).toBe(50);
    expect(errorGroupLimit(1_000_000)).toBe(ERROR_GROUP_MAX_LIMIT);
  });
});

describe.skipIf(!url)("error groups against ClickHouse", () => {
  const project = "error_group_limit_fixture";
  const second = Math.floor(NOW / 1000);
  const filters = parseTraceFilters(new URLSearchParams({ from: String((second - 3600) * 1000), to: String((second + 1) * 1000) }), (second + 1) * 1000);
  beforeAll(async () => {
    await run(`ALTER TABLE spans DELETE WHERE projectId = '${project}' SETTINGS mutations_sync = 2`);
    // 25 distinct groups; group n has n failing runs, so the order is fixed.
    const rows: string[] = [];
    for (let group = 1; group <= 25; group++) {
      for (let n = 0; n < group; n++) {
        rows.push(`('g${group}-${n}','run-${group}-${n}','${project}','tool','in','out',10,0,'m','tool_${group}','','s','u','prod','',[],'agent','{}',1,1,'Boom','failed',toDateTime(${second - 30}))`);
      }
    }
    await run(`INSERT INTO spans (spanId,runId,projectId,spanType,input,output,latencyMs,costUsd,modelId,toolName,parentSpanId,sessionId,endUserId,environment,release,tags,traceName,metadata,inputTokens,outputTokens,errorType,errorMessage,createdAt) VALUES ${rows.join(",")}`);
  });

  it("returns the top 20 by default and more only when asked, with the same total", async () => {
    const top = await traceErrorGroups(project, filters);
    expect(top.groups).toHaveLength(20);
    expect(top.total).toBe(25);
    expect(top.groups[0]!.tool).toBe("tool_25");
    const more = await traceErrorGroups(project, filters, {}, 30);
    expect(more.groups).toHaveLength(25);
    expect(more.total).toBe(25);
    expect(more.groups.slice(0, 20).map((g) => g.id)).toEqual(top.groups.map((g) => g.id));
  });
});

describe.skipIf(!url)("trace list filter counts and totals against ClickHouse", () => {
  const project = "facet_fixture";
  const second = Math.floor(NOW / 1000);
  const filters = (extra: Record<string, string> = {}) => parseTraceFilters(new URLSearchParams({
    from: String((second - 3600) * 1000), to: String((second + 1) * 1000), ...extra,
  }), (second + 1) * 1000);
  beforeAll(async () => {
    await run(`ALTER TABLE spans DELETE WHERE projectId = '${project}' SETTINGS mutations_sync = 2`);
    await insert([
      { run: "a", session: "s1", user: "u1", cost: 1, at: 50, model: "m1", name: "chat" },
      { run: "a", session: "s1", user: "u1", cost: 1, at: 49, model: "m2", name: "chat", parent: "a-0" },
      { run: "b", session: "s1", user: "u2", cost: 2, at: 40, model: "m1", name: "chat", err: "x" },
      { run: "c", session: "s2", user: "u2", cost: 3, at: 30, model: "m2", name: "search", env: "staging" },
      { run: "d", session: "s3", user: "", cost: 4, at: 20, model: "m2", name: "search", err: "x" },
    ], project);
  });

  it("counts traces per value with every filter but the field's own", async () => {
    const all = await traceFacets(project, filters());
    expect(all.modelId).toEqual([{ value: "m2", traces: 3 }, { value: "m1", traces: 2 }]);
    expect(all.traceName).toEqual([{ value: "chat", traces: 2 }, { value: "search", traces: 2 }]);
    expect(all.endUserId).toEqual([{ value: "u2", traces: 2 }, { value: "u1", traces: 1 }]);
    // Ticking m1 narrows the other fields to runs a and b, but the model list still shows every model.
    const ticked = await traceFacets(project, filters({ modelId: "m1" }));
    expect(ticked.modelId).toEqual(all.modelId);
    expect(ticked.traceName).toEqual([{ value: "chat", traces: 2 }]);
    expect(ticked.environment).toEqual([{ value: "prod", traces: 2 }]);
    // A per-trace filter (failed traces only) applies to every field.
    const failed = await traceFacets(project, filters({ status: "error" }));
    expect(failed.traceName).toEqual([{ value: "chat", traces: 1 }, { value: "search", traces: 1 }]);
    expect(failed.sessionId).toEqual([{ value: "s1", traces: 1 }, { value: "s3", traces: 1 }]);
  });

  it("chart buckets and the summary totals agree", async () => {
    const [stats, histogram] = await Promise.all([traceStats(project, filters()), traceHistogram(project, filters())]);
    expect(stats).toMatchObject({ traces: 4, errors: 2, totalCostUsd: 11, inputTokens: 50, outputTokens: 25 });
    expect(histogram.buckets.reduce((sum, bucket) => sum + bucket.traces, 0)).toBe(4);
    expect(histogram.buckets.reduce((sum, bucket) => sum + bucket.tokens, 0)).toBe(75);
    const none = await traceStats(project, filters({ q: "nothing matches this" }));
    expect(none).toMatchObject({ traces: 0, errors: 0, totalCostUsd: 0, p95DurationMs: 0 });
  });
});

describe.skipIf(!url)("Costs page totals against ClickHouse", () => {
  const project = "costs_totals_fixture";
  const now = (Math.floor(NOW / 1000) + 1) * 1000;
  const window = (minutes: number, extra: Record<string, string> = {}) => parseTraceFilters(new URLSearchParams({ from: String(now - minutes * 60_000), to: String(now), ...extra }), now);
  const day = 24 * 60;
  const cents = (value: number) => Math.round(value * 100);
  const ledger = (rows: Array<{ key: string; costUsd: number; traces: number }>) => rows.map((row) => [row.key, cents(row.costUsd), row.traces]);

  beforeAll(async () => {
    await run(`ALTER TABLE spans DELETE WHERE projectId IN ('${project}','costs_other_project') SETTINGS mutations_sync = 2`);
    await insert([
      { run: "c1", session: "s1", user: "anna", name: "support", model: "gpt-a", cost: 0.1, tin: 100, tout: 50, at: 60, tags: ["repo:shop"] },
      { run: "c1", session: "s1", user: "anna", name: "support", model: "gpt-a", cost: 0.2, tin: 100, tout: 50, at: 59, tags: ["repo:shop"] },
      { run: "c2", session: "s2", user: "anna", name: "research", model: "gpt-b", cost: 1, tin: 1000, tout: 200, at: 300 },
      { run: "c2", session: "s2", user: "anna", name: "research", type: "tool", model: "", tool: "search", cost: 0, tin: 0, tout: 0, at: 299, err: "Boom" },
      { run: "c3", session: "s2", user: "bob", name: "research", model: "gpt-a", cost: 0.05, tin: 10, tout: 5, at: 600 },
      { run: "c3", session: "s2", user: "bob", name: "research", type: "agent", model: "", cost: 0, tin: 0, tout: 0, at: 599 },
      { run: "c4", session: "cc-1", user: "", name: "claude-code", model: "gpt-b", cost: 2, tin: 5000, tout: 100, at: 120, tags: ["claude-code", "repo:api"] },
      // Before the 24 hour window: only the previous-period comparison may count it.
      { run: "c5", session: "s9", user: "anna", name: "support", model: "gpt-a", cost: 5, at: 30 * 60 },
    ], project);
    // A crash replay of the first step must not be counted twice.
    await insert([{ run: "c1", session: "s1", user: "anna", name: "support", model: "gpt-a", cost: 0.1, tin: 100, tout: 50, at: 60, tags: ["repo:shop"] }], project);
    await insert([{ run: "x1", session: "s1", user: "anna", cost: 7, at: 10 }], "costs_other_project");
  });

  it("matches the seeded runs for the last 24 hours", async () => {
    const costs = await costBreakdown(project, window(day));
    expect(cents(costs.totals.costUsd)).toBe(335);
    expect(costs.totals).toMatchObject({ traces: 4, erroredTraces: 1, steps: 7, modelCalls: 5, inputTokens: 6210, outputTokens: 405 });
    expect(cents(costs.totals.maxTraceCostUsd)).toBe(200);
    expect(costs.previous.traces).toBe(1);
    expect(cents(costs.previous.costUsd)).toBe(500);
    expect(ledger(costs.groups.model)).toEqual([["gpt-b", 300, 2], ["gpt-a", 35, 2]]);
    expect(ledger(costs.groups.user)).toEqual([["anna", 130, 2], ["bob", 5, 1]]);
    expect(ledger(costs.groups.session)).toEqual([["cc-1", 200, 1], ["s2", 105, 2], ["s1", 30, 1]]);
    expect(ledger(costs.groups.agent)).toEqual([["claude-code", 200, 1], ["research", 105, 2], ["support", 30, 1]]);
    expect(ledger(costs.groups.repo)).toEqual([["repo:api", 200, 1], ["repo:shop", 30, 1]]);
    expect(ledger(costs.groups.tool)).toEqual([["search", 0, 1]]);
    const chart = stackSeries(costs.series, costs.bucketSeconds, costs.range);
    expect(cents(chart.buckets.reduce((sum, bucket) => sum + bucket.total, 0))).toBe(335);
    expect(costs.topTraces.map((trace) => [trace.runId, cents(trace.costUsd)])).toEqual([["c4", 200], ["c2", 100], ["c1", 30], ["c3", 5]]);
  });

  it("shows what the steps inside a tool cost over all its calls, without adding that money to the total", async () => {
    const inside = "costs_inside_fixture";
    await run(`ALTER TABLE spans DELETE WHERE projectId = '${inside}' SETTINGS mutations_sync = 2`);
    const unpriced = '{"costSource":"none"}';
    const step = (parent: string, extra: Partial<Step>) => ({ run: "i1", session: "", user: "", model: "", type: "tool", cost: 0, at: 5, parent, ...extra });
    const call = (parent: string, cost: number, extra: Partial<Step> = {}) => step(parent, { type: "llm", model: "gpt-a", cost, ...extra });
    const steps = [
      step("", { type: "agent", tool: "whole run" }),
      // Two tries of one check. The second holds a step that holds a call, and the same check again.
      step("i1-0", { tool: "check" }), call("i1-1", 0.1),
      step("i1-0", { tool: "check" }), step("i1-3", { tool: "lookup" }), call("i1-4", 0.2),
      step("i1-3", { tool: "check" }), call("i1-6", 0.4),
      // A tool with its own cost shows that one. The call beside the checks is in none of them.
      step("i1-0", { tool: "paid search", cost: 1 }), call("i1-8", 0.5), call("i1-0", 2),
      step("i1-0", { tool: "unpriced" }), call("i1-11", 0, { metadata: unpriced }), step("i1-0", { tool: "plain" }),
    ];
    await insert(steps, inside);
    await insert(steps, inside);
    const costs = await costBreakdown(inside, window(60));
    expect(cents(costs.totals.costUsd)).toBe(420);
    expect(costs.groups.tool.map((row) => [row.key, row.calls, cents(row.costUsd), cents(row.insideUsd ?? 0), row.insideUnknownSteps ?? 0])).toEqual([
      ["paid search", 1, 100, 0, 0], ["check", 3, 0, 70, 0], ["lookup", 1, 0, 20, 0], ["plain", 1, 0, 0, 0], ["unpriced", 1, 0, 0, 1], ["whole run", 1, 0, 0, 0],
    ]);
    expect(cents(costs.groups.model.reduce((sum, row) => sum + row.costUsd, 0))).toBe(320);
  });

  it("narrows to a filter and a shorter window", async () => {
    const anna = await costBreakdown(project, window(day, { endUserId: encodeValues(["anna"]) }));
    expect([cents(anna.totals.costUsd), anna.totals.traces]).toEqual([130, 2]);
    const recent = await costBreakdown(project, window(200));
    expect([cents(recent.totals.costUsd), recent.totals.traces]).toEqual([230, 2]);
    const month = await costBreakdown(project, window(30 * day));
    expect([cents(month.totals.costUsd), month.totals.traces]).toEqual([835, 5]);
    const repo = await costBreakdown(project, window(day, { tag: encodeValues(["repo:api"]) }));
    expect(cents(repo.totals.costUsd)).toBe(200);
    const { codingAgentSummary } = await import("./coding-agents");
    const claudeCode = await codingAgentSummary(project, 7);
    expect([cents(claudeCode.totals.costUsd), claudeCode.totals.sessions]).toEqual([200, 1]);
  });
});

describe.skipIf(!url)("run order against ClickHouse", () => {
  it("says which runs failed in the order they started", async () => {
    const project = "order_fixture";
    await run(`ALTER TABLE spans DELETE WHERE projectId = '${project}' SETTINGS mutations_sync = 2`);
    await insert([
      { run: "o3", session: "s", user: "u", cost: 0, at: 10 },
      { run: "o1", session: "s", user: "u", cost: 0, at: 30 },
      { run: "o2", session: "s", user: "u", cost: 0, at: 20, err: "x" },
    ], project);
    const window = parseGroupFilters(new URLSearchParams({ from: String(NOW - 3_600_000), to: String(NOW) }), NOW);
    expect((await listGroups(project, "session", window)).rows[0]?.outcomes).toEqual([false, true, false]);
    expect((await groupDetail(project, "user", "u", NOW)).row?.outcomes).toEqual([false, true, false]);
  });
});

describe.skipIf(!url)("the question in the run list against ClickHouse", () => {
  const Q = "proj_question_test";
  const system = { role: "system", content: `You help customers. ${"Look things up first. ".repeat(40)}` };
  const cases: Record<string, [unknown, string, string?]> = {
    openai: [[system, { role: "user", content: "Where is A1?" }], "Where is A1?"],
    history: [[system, { role: "user", content: "Hi" }, { role: "assistant", content: "Hello" }, { role: "user", content: "Where is B2?" }], "Where is B2?"],
    vercel: [{ tools: [{ name: "lookupOrder", description: "x".repeat(400) }], prompt: [system, { role: "user", content: [{ type: "text", text: "Where is C3?" }] }] }, "Where is C3?"],
    anthropic: [{ system: "s", messages: [{ role: "user", content: "Where is D4?" }] }, "Where is D4?"],
    gemini: [{ contents: [{ role: "user", parts: [{ text: "Where is E5?" }] }] }, "Where is E5?"],
    plain: ["Where is F6?", "Where is F6?"],
    // The arguments of the person's own function: messages in there are an older part of the talk.
    ownStep: [{ question: "Hi", messages: [{ role: "user", content: "old question" }] }, '{"question":"Hi","messages":[{"role":"user","content":"old question"}]}', "agent"],
    ownList: [[system, { role: "user", content: "Where is H8?" }], "Where is H8?", "agent"],
    arguments: [{ order_id: "G7" }, '{"order_id":"G7"}'],
    picture: [[{ role: "user", content: [{ type: "image_url" }] }], '[{"role":"user","content":[{"type":"image_url"}]}]'],
  };
  it("shows what the person asked, also behind a long system prompt or a list of tools", async () => {
    await run(`ALTER TABLE spans DELETE WHERE projectId = '${Q}' SETTINGS mutations_sync = 2`);
    await insert(Object.entries(cases).map(([name, [, , type]]) => ({ run: name, session: "", user: "", cost: 0, at: 5, name, type })), Q);
    for (const [name, [input]] of Object.entries(cases)) {
      await run(`ALTER TABLE spans UPDATE input = '${esc(typeof input === "string" ? input : JSON.stringify(input))}' WHERE projectId = '${Q}' AND runId = '${name}' SETTINGS mutations_sync = 2`);
    }
    const { rows } = await listTraces(Q, parseTraceFilters(new URLSearchParams({ from: String(NOW - 3_600_000), to: String(NOW) }), NOW));
    expect(Object.fromEntries(rows.map((row) => [row.runId, row.inputPreview]))).toEqual(Object.fromEntries(Object.entries(cases).map(([name, [, shown]]) => [name, shown])));
  });
});

describe.skipIf(!url)("unknown cost against ClickHouse", () => {
  const U = "proj_unknown_cost";
  const unknown = '{"costSource":"none"}';
  beforeAll(async () => {
    await run(`ALTER TABLE spans DELETE WHERE projectId = '${U}' SETTINGS mutations_sync = 2`);
    await insert([
      { run: "part", session: "s1", user: "anna", cost: 0.25, at: 30 },
      { run: "part", session: "s1", user: "anna", cost: 0, at: 29, model: "mystery", metadata: unknown },
      { run: "none", session: "s2", user: "bo", cost: 0, at: 20, model: "mystery", metadata: unknown },
      // Token totals an older version marked on a wrapper step: they repeat its child calls.
      { run: "free", session: "s3", user: "cy", cost: 0, at: 11, type: "span", model: "", metadata: unknown },
      // A local model priced at $0: tokens and no cost, but nothing unknown.
      { run: "free", session: "s3", user: "cy", cost: 0, at: 10, model: "llama-local" },
    ], U);
  });
  const range = { from: String(NOW - 86_400_000), to: String(NOW + 60_000) };

  it("counts unknown steps on runs, totals, users and sessions, and leaves a real $0 alone", async () => {
    const list = await listTraces(U, parseTraceFilters(new URLSearchParams(range), NOW));
    expect(Object.fromEntries(list.rows.map((r) => [r.runId, [r.totalCostUsd, r.unknownCostSteps]]))).toEqual({ part: [0.25, 1], none: [0, 1], free: [0, 0] });
    const filters = parseTraceFilters(new URLSearchParams(range), NOW);
    expect((await traceStats(U, filters)).unknownCostSteps).toBe(2);
    expect((await traceHistogram(U, filters)).buckets.reduce((sum, b) => sum + (b.unknownCostSteps ?? 0), 0)).toBe(2);
    for (const kind of ["user", "session"] as const) {
      const { rows, stats } = await listGroups(U, kind, parseGroupFilters(new URLSearchParams({ ...range, sort: "id", dir: "asc" }), NOW));
      expect(rows.map((r) => r.unknownCostSteps)).toEqual([1, 1, 0]);
      expect(stats.unknownCostSteps).toBe(2);
    }
    const costs = await costBreakdown(U, filters, "none-such-key");
    expect(costs.totals.unknownCostSteps).toBe(2);
    expect(costs.groups.model.find((g) => g.key === "llama-local")?.unknownCostSteps).toBe(0);
    expect(costs.groups.model.find((g) => g.key === "mystery")?.unknownCostSteps).toBe(2);
    expect(costs.metadata?.rows[0]?.unknownCostSteps).toBe(2);
  });

  it("counts unknown steps on the Steps page, listed and grouped", async () => {
    const filters = parseTraceFilters(new URLSearchParams(range), NOW);
    const listed = await traceSteps(U, filters);
    expect(listed.stats.unknownCostSteps).toBe(2);
    expect(listed.rows.map((r) => r.unknownCostSteps).sort()).toEqual([0, 0, 0, 1, 1]);
    const grouped = await traceSteps(U, filters, true);
    expect(grouped.rows.reduce((sum, r) => sum + (r.unknownCostSteps ?? 0), 0)).toBe(2);
  });
});

describe.skipIf(!url)("runs that started before the time range against ClickHouse", () => {
  const project = "started_earlier_fixture";
  const second = Math.floor(Date.now() / 1000);
  // [run, seconds ago it started, type, parent, error, latency ms, span id]. The range is the last hour.
  const steps: Array<[string, number, string, string, string, number, string]> = [
    // The root failed a moment ago. Inside the range a step failed and a later one went well.
    ["failed-now", 4000, "error", "", "Boom", 3_990_000, "a1"], ["failed-now", 60, "tool", "a1", "Boom", 100, "a2"], ["failed-now", 50, "llm", "a1", "", 9000, "a3"],
    ["failed-quiet", 5000, "error", "", "Boom", 4_100_000, "b1"], ["failed-quiet", 1000, "tool", "b1", "Boom", 100, "b2"], ["failed-quiet", 950, "llm", "b1", "", 9000, "b3"],
    ["finished", 4000, "run_end", "", "", 3_990_000, "c1"], ["finished", 60, "llm", "c1", "", 100, "c2"],
    ["finished-root", 4000, "agent", "", "", 3_990_000, "g1"], ["finished-root", 60, "llm", "g1", "", 100, "g2"],
    ["finished-saved", 4000, "run_end", "", "", 3_990_000, "d1"], ["finished-saved", 60, "tool", "d1", "Boom", 100, "d2"],
    // Nothing closed this one, and an end from before the range does not close what came after it.
    ["still-going", 4000, "llm", "e1", "", 100, "e2"], ["still-going", 60, "llm", "e1", "", 100, "e3"],
    ["next-turn", 7200, "run_end", "", "", 100, "f1"], ["next-turn", 60, "llm", "f2", "", 100, "f3"],
  ];
  beforeAll(async () => {
    await run(`ALTER TABLE spans DELETE WHERE projectId = '${project}' SETTINGS mutations_sync = 2`);
    await run(`INSERT INTO spans (spanId,runId,projectId,spanType,latencyMs,parentSpanId,sessionId,traceName,errorType,createdAt) VALUES ${steps.map(([id, ago, type, parent, err, latency, span]) =>
      `('${span}','${id}','${project}','${type}',${latency},'${parent}','s','agent','${err}',toDateTime(${second - ago}))`).join(",")}`);
  });

  it("reads how the run ended, although the step that ended it is stored before the range", async () => {
    const range = { from: String((second - 3600) * 1000), to: String((second + 60) * 1000) };
    const parse = (extra: Record<string, string> = {}) => parseTraceFilters(new URLSearchParams({ ...range, pageSize: "50", ...extra }), (second + 60) * 1000);
    const state = (row: { errorCount: number; running?: unknown; recovered?: unknown }) => (Number(row.running) ? "running" : Number(row.recovered) ? "recovered" : Number(row.errorCount) ? "failed" : "ok");
    const expected = { "failed-now": "failed", "failed-quiet": "failed", finished: "ok", "finished-root": "ok", "finished-saved": "recovered", "still-going": "running", "next-turn": "running" };
    // The second sort reads full rows in one query instead of lean rows first.
    for (const sort of ["startedAt", "name"]) expect(Object.fromEntries((await listTraces(project, parse({ sort }))).rows.map((row) => [row.runId, state(row)]))).toEqual(expected);
    expect((await listTraces(project, parse({ failedOnly: "1" }))).rows.map((row) => row.runId).sort()).toEqual(["failed-now", "failed-quiet"]);
    expect(await traceStats(project, parse())).toMatchObject({ traces: 7, errors: 2, recovered: 1, runningTraces: 2 });
    expect((await traceErrorGroups(project, parse())).groups).toMatchObject([{ traces: 3, recoveredTraces: 1, runningTraces: 0 }]);
    expect((await costBreakdown(project, parse())).totals).toMatchObject({ erroredTraces: 2 });
    expect((await traceAgentTable(project, parse()))[0]).toMatchObject({ runs: 7, failedRuns: 2 });
    expect((await listGroups(project, "session", parseGroupFilters(new URLSearchParams(range), (second + 60) * 1000))).rows).toMatchObject([{ runs: 7, failedRuns: 2 }]);
  });
});

describe.skipIf(!url)("running, quiet and ended runs against ClickHouse", () => {
  const project = "running_fixture";
  const second = Math.floor(Date.now() / 1000);
  const filters = (extra: Record<string, string> = {}) => parseTraceFilters(new URLSearchParams({ from: String((second - 3600) * 1000), to: String((second + 60) * 1000), ...extra }), (second + 60) * 1000);
  const hex = (n: number) => n.toString(16).padStart(16, "0");
  // [run, seconds ago it started, type, parent, error, latency ms, span id]
  const steps: Array<[string, number, string, string, string, number, string]> = [
    // Still going: an SDK tool step failed, and an OpenTelemetry step failed inside its run.
    ["sdk-live", 60, "tool", "root", "Boom", 100, "a1"], ["sdk-live", 30, "llm", "root", "", 900, "a2"],
    ["otel-live", 60, "error", hex(1), "Boom", 100, hex(2)], ["otel-live", 30, "llm", hex(1), "", 900, hex(3)],
    // The last step failed, but nothing says the run is over yet.
    ["just-failed", 20, "tool", "root", "Boom", 100, "b1"],
    // A clean run that is going.
    ["clean-live", 20, "llm", "root", "", 100, "c1"],
    // One failed call outside an agent, and one a second try outside an agent got past. Neither has anything around it still to end.
    ["lone-failed", 20, "llm", "", "Boom", 100, "l1"], ["lone-saved", 20, "llm", "", "Boom", 100, "m1"], ["lone-saved", 15, "llm", "", "", 100, "m2"],
    // Ended with an error seconds ago: an SDK root, an SDK error step that ends its run, an OpenTelemetry root.
    ["root-failed", 20, "error", "", "Boom", 100, "d1"], ["sdk-stopped", 20, "error", "root", "Boom", 100, "e1"], ["otel-failed", 20, "error", "", "Boom", 100, hex(4)],
    // Quiet: died on a failed step, or went on after one and then stopped sending.
    ["died", 900, "llm", "root", "", 100, "f1"], ["died", 890, "tool", "root", "Boom", 100, "f2"],
    ["went-on", 900, "tool", "root", "Boom", 100, "g1"], ["went-on", 890, "llm", "root", "", 100, "g2"],
    // Both ends fall in the same second, so the order is unknown and the failure is kept.
    ["unclear", 900, "tool", "root", "Boom", 100, "h1"], ["unclear", 900, "llm", "root", "", 800, "h2"],
    // An OpenTelemetry run that went quiet without its root is stored as failed, and stays so here.
    ["otel-died", 900, "error", hex(1), "Boom", 100, hex(5)], ["otel-died", 890, "llm", hex(1), "", 100, hex(6)],
    // The failed step started long ago and ended a minute ago, so the run was heard from recently.
    ["slow-step", 660, "tool", "root", "Boom", 600_000, "i1"],
    // A step stamped far in the future does not keep a quiet run open.
    ["wrong-clock", 900, "tool", "root", "Boom", 86_400_000, "j1"],
    ["saved", 30, "tool", "k2", "Boom", 100, "k1"], ["saved", 31, "run_end", "", "", 9000, "k2"],
  ];
  const failed = ["died", "lone-failed", "otel-died", "otel-failed", "root-failed", "sdk-stopped", "unclear", "wrong-clock"];
  const running = ["clean-live", "just-failed", "otel-live", "sdk-live", "slow-step"];
  beforeAll(async () => {
    await run(`ALTER TABLE spans DELETE WHERE projectId = '${project}' SETTINGS mutations_sync = 2`);
    await run(`INSERT INTO spans (spanId,runId,projectId,spanType,input,output,latencyMs,costUsd,modelId,toolName,parentSpanId,sessionId,endUserId,environment,release,tags,traceName,metadata,inputTokens,outputTokens,errorType,createdAt) VALUES ${steps.map(([id, ago, type, parent, err, latency, span]) =>
      `('${span}','${id}','${project}','${type}','in','out',${latency},0,'m','t','${parent}','s','u','prod','v1',[],'agent','{}',1,1,'${err}',toDateTime(${second - ago}))`).join(",")}`);
  });

  it("gives each run one state in the list and counts it once in the totals", async () => {
    const { rows } = await listTraces(project, filters({ pageSize: "50" }));
    const state = (row: (typeof rows)[number]) => [row.running, row.recovered, Number(row.errorCount) > 0 && !Number(row.running) && !Number(row.recovered)].filter(Boolean).length;
    expect(rows.filter((row) => Number(row.running)).map((row) => row.runId).sort()).toEqual(running);
    expect(rows.filter((row) => Number(row.recovered)).map((row) => row.runId).sort()).toEqual(["lone-saved", "saved", "went-on"]);
    expect(rows.map(state)).toEqual(rows.map(() => 1));
    expect(rows.find((row) => row.runId === "otel-live")).toMatchObject({ errorCount: 1 });
    expect(await getRunSummary(project, "otel-live")).toMatchObject({ running: 1, errorCount: 1 });
    expect(await traceStats(project, filters())).toMatchObject({ traces: 16, errors: 8, recovered: 3, runningTraces: 5 });
  });

  it("uses the same failed runs everywhere they are listed or counted", async () => {
    expect((await listTraces(project, filters({ failedOnly: "1", pageSize: "50" }))).rows.map((row) => row.runId).sort()).toEqual(failed);
    expect((await listTraces(project, filters({ status: "error", pageSize: "50" }))).total).toBe(15);
    expect((await traceHistogram(project, filters())).buckets.reduce((sum, bucket) => sum + bucket.errors, 0)).toBe(8);
    expect((await traceActivity(project, filters(), "UTC")).reduce((sum, day) => sum + day.errors, 0)).toBe(8);
    expect((await traceAgentTable(project, filters()))[0]).toMatchObject({ runs: 16, failedRuns: 8 });
    expect((await traceGroupComparison(project, filters(), "release"))[0]).toMatchObject({ runs: 16, failedRuns: 8 });
    expect((await costBreakdown(project, filters())).totals).toMatchObject({ erroredTraces: 8 });
    expect((await traceTopicInputs(project, filters())).traces.filter((trace) => trace.hasError).map((trace) => trace.runId).sort()).toEqual(failed);
    const { paths } = await traceAgentPaths(project, filters());
    expect(Math.round(paths.reduce((sum, path) => sum + path.runs * (1 - path.successRate), 0))).toBe(8);
    const sessions = await listGroups(project, "session", parseGroupFilters(new URLSearchParams({ from: String((second - 3600) * 1000), to: String((second + 60) * 1000) }), (second + 60) * 1000));
    expect(sessions.rows).toMatchObject([{ runs: 16, failedRuns: 8 }]);
  });

  it("says how many runs behind an error are still going, and shows a failed one as the example", async () => {
    const { groups } = await traceErrorGroups(project, filters());
    expect(groups).toMatchObject([{ traces: 15, recoveredTraces: 3, runningTraces: 4 }]);
    expect(failed).toContain(groups[0]!.sampleRunId);
  });
});
