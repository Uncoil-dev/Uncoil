import { describe, expect, it } from "vitest";
import { buildKeptRun, MAX_KEPT_BYTES, MAX_KEPT_STEPS, readKeptRun } from "./kept-run";
import { keptRunSpans } from "./kept-run-spans";
import { analyzeLog } from "./tools/log-checker";

const lines = (rows: unknown[]) => rows.map((row) => JSON.stringify(row)).join("\n");
const ID = "kept_00000000-0000-4000-8000-000000000000";
const secrets = ["sk-ant-api03-abcdefghijklmnopqrstuvwxyz", "kari@example.com", "hunter2secret", "+47 912 34 567"];

const session = lines([
  { type: "user", timestamp: "2026-12-30T10:00:00Z", message: { role: "user", content: `Deploy it, mail ${secrets[1]} or call ${secrets[3]}` } },
  { type: "assistant", timestamp: "2026-12-30T10:00:03Z", message: { id: "m1", role: "assistant", model: "claude-opus-5-6", usage: { input_tokens: 10, output_tokens: 40, cache_read_input_tokens: 9_000 }, content: [{ type: "tool_use", id: "t1", name: "Bash", input: { command: `KEY=${secrets[0]} deploy --password="${secrets[2]}"` } }] } },
  { type: "user", timestamp: "2026-12-30T10:00:08Z", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", is_error: true, content: `refused for {"password":"${secrets[2]}"}` }] } },
]);

describe("a kept run", () => {
  it("holds the steps of the log without its secrets and personal details", () => {
    const run = buildKeptRun(analyzeLog(session), ID);
    expect(run.steps.map((step) => [step.name, step.failed, step.atMs, step.durationMs])).toEqual([["assistant reply", false, 0, 3000], ["Bash", true, 3000, 5000]]);
    for (const secret of secrets) expect(JSON.stringify(run)).not.toContain(secret);
    expect(run.hidden).toBeGreaterThanOrEqual(4);
    expect(run.steps[0].input).toContain("Deploy it");
    expect(readKeptRun(JSON.parse(JSON.stringify(run)))).toEqual(JSON.parse(JSON.stringify(run)));
  });

  it("never keeps half a secret, wherever it stands in a failed step", () => {
    const hidden = [`ghp_${"QzXwVb12ab".repeat(4)}`, "postgres://admin:QzXwVbQzXwVb@db.example.com/app", "Bearer QzXwVb12abQzXwVb12abQzXwVb12ab", "QzXwVb.smith@example.com"];
    for (const secret of hidden) {
      for (let at = 40; at < 420; at += 5) {
        const text = `Error: ${"no ".repeat(at / 3)}${secret} and more`;
        const logs = [
          session.replace(/refused for[^}]*}/, text),
          `2026-12-30 10:00:00 ERROR ${text}`,
          JSON.stringify([{ name: "a", type: "tool", error: text }, { name: text, type: "tool", error: { detail: text } }]),
        ];
        for (const log of logs) expect(JSON.stringify(buildKeptRun(analyzeLog(log), ID))).not.toContain("QzXw");
      }
    }
    for (const line of ["action: QzXwVb.smith@example.com", "claude-QzXwVb@example.com asked", "INFO sent to QzXwVb.smith@example.com"]) {
      expect(JSON.stringify(buildKeptRun(analyzeLog(`2026-12-30 10:00:00 ${line}`), ID))).not.toContain("QzXw");
    }
  });

  it("keeps the stretch with the first failure when a log is too long, and fits in one request", () => {
    const steps = Array.from({ length: 2_000 }, (_, i) => ({ name: `s${i}`, type: "tool", output: "é".repeat(1_500), ...(i === 1_500 ? { error: "boom" } : {}) }));
    const run = buildKeptRun(analyzeLog(JSON.stringify(steps)), ID);
    expect(run.steps).toHaveLength(MAX_KEPT_STEPS);
    expect(run.leftOut).toBe(1_500);
    expect(run.steps.some((step) => step.failed)).toBe(true);
    expect(new TextEncoder().encode(JSON.stringify(run)).byteLength).toBeLessThanOrEqual(MAX_KEPT_BYTES);
  });

  it("is refused in any other shape, and after a day", () => {
    const run = buildKeptRun(analyzeLog(session), ID);
    for (const bad of [null, [], {}, { ...run, id: "run_1" }, { ...run, steps: [] }, { ...run, steps: [{ ...run.steps[0], atMs: "1" }] }, { ...run, steps: [{ ...run.steps[0], input: "x".repeat(20_000) }] }, { ...run, keptAt: run.keptAt - 25 * 3_600_000 }]) expect(readKeptRun(bad)).toBeNull();
  });

  it("becomes a finished run that failed at its last step", () => {
    const run = buildKeptRun(analyzeLog(session), ID);
    const [root, reply, command] = keptRunSpans(run, "p1");
    expect(root).toMatchObject({ runId: ID, spanType: "error", parentSpanId: "", latencyMs: 8000, metadata: { loggedAt: "2026-12-30T10:00:00.000Z" } });
    expect(Date.parse(root.createdAt) + 8000).toBe(run.keptAt);
    expect(reply).toMatchObject({ spanType: "llm_call", parentSpanId: root.spanId, modelId: "claude-opus-5-6", inputTokens: 9_010, outputTokens: 40 });
    expect(reply.costUsd).toBeGreaterThan(0);
    expect(command).toMatchObject({ spanType: "tool_call", toolName: "Bash", errorType: "error" });
  });

  it("names a model step whose model the log does not say", () => {
    const run = buildKeptRun(analyzeLog(JSON.stringify([{ role: "user", content: "Hi" }, { role: "assistant", content: "Hello" }])), ID);
    expect(keptRunSpans(run, "p1")[1]).toMatchObject({ spanType: "llm_call", modelId: "", toolName: "assistant reply" });
  });

  it("ends well when the agent carried on after a failure", () => {
    const run = buildKeptRun(analyzeLog(JSON.stringify([{ name: "a", type: "tool", error: "boom" }, { name: "b", type: "tool", output: "ok" }])), ID);
    const [root, first] = keptRunSpans(run, "p1");
    expect([root.spanType, root.errorType, first.errorType]).toEqual(["run_end", "", "error"]);
  });
});
