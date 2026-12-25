// @vitest-environment node
// Runs the coding-agent queries against a real ClickHouse. Skipped unless CLICKHOUSE_URL is set:
//   CLICKHOUSE_URL=http://127.0.0.1:8123 npm run test:coding-agents-sql
import { describe, expect, it } from "vitest";
const url = process.env.CLICKHOUSE_URL;
describe.skipIf(!url)("codingAgentSummary against ClickHouse", () => {
  const P = "proj_coding_agents_test";
  const run = async (sql: string) => {
    const headers = process.env.CLICKHOUSE_PASSWORD ? { Authorization: "Basic " + Buffer.from(`${process.env.CLICKHOUSE_USER ?? "default"}:${process.env.CLICKHOUSE_PASSWORD}`).toString("base64") } : undefined;
    const res = await fetch(`${url}/?database=${process.env.CLICKHOUSE_DATABASE ?? "tracify"}`, { method: "POST", headers, body: sql });
    if (!res.ok) throw new Error(await res.text());
  };
  type Step = { run: string; session: string; tags: string[]; type?: string; model?: string; tool?: string; cost?: number; tin?: number; tout?: number; meta?: string; err?: boolean; daysAgo?: number };
  const insert = (steps: Step[]) => run(`INSERT INTO spans (spanId,runId,projectId,spanType,input,output,latencyMs,costUsd,modelId,toolName,parentSpanId,sessionId,endUserId,environment,release,tags,traceName,metadata,inputTokens,outputTokens,errorType,createdAt) VALUES ${steps
    .map((s, i) => `('${s.run}-${i}','${s.run}','${P}','${s.type ?? "llm_call"}','','',10,${s.cost ?? 0},'${s.model ?? ""}','${s.tool ?? ""}','','${s.session}','dev-1','prod','',[${s.tags.map((t) => `'${t}'`).join(",")}],'turn','${s.meta ?? "{}"}',${s.tin ?? 0},${s.tout ?? 0},'${s.err ? "tool_error" : ""}',now() - INTERVAL ${s.daysAgo ?? 0} DAY)`).join(",")}`);

  it("counts only coding-agent steps in the window and ranks sessions, repos and failing tools", async () => {
    await run(`ALTER TABLE spans DELETE WHERE projectId = '${P}' SETTINGS mutations_sync = 2`);
    const cc = ["claude-code", "repo:shop-api"];
    await insert([
      { run: "t1", session: "s1", tags: cc, model: "claude-opus-5-5", cost: 3, tin: 150_000, tout: 400, meta: '{"cacheReadTokens":120000,"cacheWriteTokens":1000}' },
      { run: "t1", session: "s1", tags: cc, type: "tool_call", tool: "Bash", err: true },
      { run: "t2", session: "s2", tags: ["codex"], model: "gpt-5", cost: 1, tin: 2000, tout: 3000 },
      { run: "t2", session: "s2", tags: ["codex", "repo:web"], type: "tool_call", tool: "Read" },
      // An OpenTelemetry source that counts cache tokens apart from inputTokens.
      { run: "t3", session: "", tags: ["claude-code"], model: "claude-sonnet-5-5", tin: 10, meta: '{"cacheReadTokens":200000,"cacheWriteTokens":0}' },
      { run: "old", session: "s3", tags: cc, model: "claude-opus-5-5", cost: 50, daysAgo: 40 },
      { run: "app", session: "s4", tags: ["support-bot"], model: "gpt-5", cost: 9 },
    ]);
    const { codingAgentSummary } = await import("./coding-agents");
    const summary = await codingAgentSummary(P, 30);
    expect(summary.totals).toMatchObject({ costUsd: 4, sessions: 2, turns: 3, modelCalls: 3, inputTokens: 352_010, cacheReadTokens: 320_000, toolCalls: 2, toolErrors: 1, bigContextCalls: 2 });
    expect(summary.agents.map((row) => [row.key, row.costUsd, row.count])).toEqual([["claude-code", 3, 1], ["codex", 1, 1]]);
    expect(summary.sessions.map((row) => [row.key, row.costUsd, row.detail])).toEqual([["s1", 3, "repo:shop-api"], ["s2", 1, "repo:web"]]);
    expect(summary.repos.map((row) => [row.key, row.count])).toEqual([["repo:shop-api", 1], ["repo:web", 1]]);
    expect(summary.models[0]).toMatchObject({ key: "claude-opus-5-5", shortCostUsd: 3 });
    expect(summary.failingTools.map((row) => [row.key, row.count])).toEqual([["Bash", 1]]);
  });

  it("says how many steps have no known cost", async () => {
    const { codingAgentSummary } = await import("./coding-agents");
    await insert([{ run: "t4", session: "s1", tags: ["claude-code", "repo:shop-api"], model: "mystery", meta: '{"costSource":"none"}' }]);
    const summary = await codingAgentSummary(P, 30);
    expect(summary.totals.unknownCostSteps).toBe(1);
    expect(summary.agents.map((row) => row.unknownCostSteps)).toEqual([1, 0]);
    expect(summary.sessions.map((row) => [row.key, row.unknownCostSteps])).toEqual([["s1", 1], ["s2", 0]]);
    expect(summary.repos.map((row) => row.unknownCostSteps)).toEqual([1, 0]);
    await run(`ALTER TABLE spans DELETE WHERE projectId = '${P}' AND runId = 't4' SETTINGS mutations_sync = 2`);
  });

  it("counts a step stored twice once", async () => {
    const { codingAgentSummary } = await import("./coding-agents");
    const { costDoctor } = await import("./cost-doctor-data");
    const window = [Date.now() - 30 * 86_400_000, Date.now() + 60_000] as const;
    const before = await costDoctor(P, ...window);
    // An SDK replay after a crash stores the same span again.
    await run(`INSERT INTO spans SELECT * FROM spans WHERE projectId = '${P}' AND spanId = 't1-0'`);
    expect((await codingAgentSummary(P, 30)).totals).toMatchObject({ costUsd: 4, modelCalls: 3 });
    expect((await costDoctor(P, ...window)).spendUsd).toBe(before.spendUsd);
  });
});
