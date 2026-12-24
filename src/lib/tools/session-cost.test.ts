import assert from "node:assert/strict";
import test from "node:test";
import { analyzeSession, priceFor } from "./session-cost.ts";
import { getModel } from "./models.ts";

const jsonl = (rows: unknown[]) => rows.map((r) => JSON.stringify(r)).join("\n");

const claude = jsonl([
  { type: "user", timestamp: "2026-12-01T10:00:00Z", message: { role: "user", content: "Fix the failing test" } },
  { type: "assistant", timestamp: "2026-12-01T10:00:02Z", message: { id: "m1", model: "claude-sonnet-4-6-20260101", content: [{ type: "text", text: "Running." }], usage: { input_tokens: 1000, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, output_tokens: 5 } } },
  { type: "assistant", timestamp: "2026-12-01T10:00:03Z", message: { id: "m1", model: "claude-sonnet-4-6-20260101", content: [{ type: "tool_use", id: "t1", name: "Bash", input: {} }], usage: { input_tokens: 1000, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, output_tokens: 100 } } },
  { type: "user", timestamp: "2026-12-01T10:00:05Z", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", is_error: true, content: "1 failed" }] } },
  { type: "user", isMeta: true, timestamp: "2026-12-01T10:00:05Z", message: { role: "user", content: "<system-reminder>x</system-reminder>" } },
  { type: "assistant", isSidechain: true, timestamp: "2026-12-01T10:00:06Z", message: { id: "side", model: "claude-haiku-4-5", content: [], usage: { input_tokens: 1000, output_tokens: 0 } } },
  { type: "user", timestamp: "2026-12-01T10:01:00Z", message: { role: "user", content: "Thanks, now commit" } },
  { type: "assistant", timestamp: "2026-12-01T10:01:02Z", message: { id: "m2", model: "claude-sonnet-4-6", content: [], usage: { input_tokens: 0, cache_read_input_tokens: 1_000_000, cache_creation_input_tokens: 1_000_000, output_tokens: 0 } } },
]);

test("Claude Code: repeated usage lines count once, cache reads and writes use their own prices", () => {
  const r = analyzeSession(claude);
  assert.equal(r.agent, "claude-code");
  assert.equal(r.turns.length, 2, "meta lines and tool results do not start a prompt");
  const sonnet = getModel("claude-sonnet-4-6")!;
  const haiku = getModel("claude-haiku-4-5")!;
  const first = (1000 * sonnet.input + 100 * sonnet.output + 1000 * haiku.input) / 1e6;
  assert.equal(r.turns[0].calls.length, 2);
  assert.ok(Math.abs(r.turns[0].cost - first) < 1e-12);
  assert.equal(r.turns[0].failedTools, 1);
  assert.deepEqual(r.toolCounts, [{ name: "Bash", count: 1 }]);
  assert.ok(Math.abs(r.turns[1].cost - (sonnet.cached! + sonnet.input * 1.25)) < 1e-9);
  assert.ok(r.totals.subagentCost > 0);
  assert.ok(r.findings.some((f) => f.id === "failed-tools"));
});

test("Codex: a repeated token count is not billed twice and cached input is split out", () => {
  const usage = { input_tokens: 1000, cached_input_tokens: 800, output_tokens: 50 };
  const r = analyzeSession(jsonl([
    { timestamp: "2026-06-03T10:00:00Z", type: "session_meta", payload: { id: "s" } },
    { timestamp: "2026-06-03T10:00:01Z", type: "event_msg", payload: { type: "task_started" } },
    { timestamp: "2026-06-03T10:00:01Z", type: "turn_context", payload: { model: "gpt-5.4-codex" } },
    { timestamp: "2026-06-03T10:00:01Z", type: "event_msg", payload: { type: "user_message", message: "List the files" } },
    { timestamp: "2026-06-03T10:00:02Z", type: "response_item", payload: { type: "function_call", name: "exec_command", call_id: "c1" } },
    { timestamp: "2026-06-03T10:00:02Z", type: "event_msg", payload: { type: "token_count", info: { last_token_usage: usage, total_token_usage: { total_tokens: 1050 } } } },
    { timestamp: "2026-06-03T10:00:03Z", type: "event_msg", payload: { type: "token_count", info: { last_token_usage: usage, total_token_usage: { total_tokens: 1050 } } } },
    { timestamp: "2026-06-03T10:00:03Z", type: "event_msg", payload: { type: "exec_command_end", call_id: "c1", exit_code: 2 } },
  ]));
  assert.equal(r.agent, "codex");
  assert.equal(r.turns.length, 1);
  assert.equal(r.turns[0].prompt, "List the files");
  assert.equal(r.totals.calls, 1);
  assert.equal(r.totals.freshInput, 200);
  assert.equal(r.totals.cacheRead, 800);
  assert.equal(r.totals.failedTools, 1);
  const m = getModel("gpt-5.4")!;
  assert.ok(Math.abs(r.totals.cost - (200 * m.input + 800 * m.cached! + 50 * m.output) / 1e6) < 1e-12);
  assert.equal(r.models[0].pricedAs, m.name);
});

test("Codex: the newest session files show the prompt and what failed", () => {
  const item = (value: object) => ({ timestamp: "2026-12-22T10:00:02Z", type: "event_msg", payload: { type: "item_completed", turn_id: "t", item: value } });
  const command = { type: "CommandExecution", source: "unified_exec_startup" };
  const r = analyzeSession(jsonl([
    { timestamp: "2026-12-22T10:00:00Z", type: "session_meta", payload: { id: "s" } },
    { timestamp: "2026-12-22T10:00:01Z", type: "event_msg", payload: { type: "task_started", turn_id: "t" } },
    { timestamp: "2026-12-22T10:00:01Z", type: "turn_context", payload: { model: "gpt-5.6-sol" } },
    item({ type: "UserMessage", content: [{ type: "mention", text: "notes.md" }, { type: "text", text: "Fix the build" }] }),
    { timestamp: "2026-12-22T10:00:02Z", type: "response_item", payload: { type: "custom_tool_call", name: "exec", call_id: "c" } },
    item({ ...command, status: "failed", exit_code: 3 }),
    item({ ...command, status: "completed", exit_code: 0 }),
    item({ type: "McpToolCall", status: "failed" }),
    item({ ...command, source: "user_shell", status: "failed", exit_code: 9 }),
    item({ type: "UserMessage", content: [{ type: "text", text: "Only the tests" }] }),
    { timestamp: "2026-12-22T10:00:03Z", type: "event_msg", payload: { type: "token_count", info: { last_token_usage: { input_tokens: 1000, output_tokens: 10 }, total_token_usage: { total_tokens: 1010 } } } },
    { timestamp: "2026-12-22T10:00:04Z", type: "event_msg", payload: { type: "task_started", turn_id: "u" } },
    { timestamp: "2026-12-22T10:00:04Z", type: "event_msg", payload: { type: "token_count", info: { last_token_usage: { input_tokens: 1000, output_tokens: 10 }, total_token_usage: { total_tokens: 2020 } } } },
    item({ ...command, status: "failed", exit_code: -1 }),
  ]));
  assert.deepEqual(r.turns.map((turn) => turn.prompt), ["Fix the build", ""], "a message sent while Codex works belongs to the same prompt");
  assert.deepEqual(r.turns.map((turn) => turn.failedTools), [3, 0], "a command the person typed is not the agent's, and a late failure belongs to the prompt that started it");
});

test("Codex: cache writes are part of the input and cost 1.25 times the input price from GPT-5.6 on", () => {
  const session = (model: string) => analyzeSession(jsonl([
    { type: "event_msg", payload: { type: "task_started" } },
    { type: "turn_context", payload: { model } },
    { type: "event_msg", payload: { type: "token_count", info: { last_token_usage: { input_tokens: 100_000, cached_input_tokens: 60_000, cache_write_input_tokens: 30_000, output_tokens: 1000 }, total_token_usage: { total_tokens: 101_000 } } } },
  ]));
  const r = session("gpt-5.6-sol");
  assert.deepEqual([r.totals.freshInput, r.totals.cacheRead, r.totals.cacheWrite], [10_000, 60_000, 30_000]);
  // $5 in, $0.50 cached, $6.25 cache write and $30 out per million
  assert.ok(Math.abs(r.totals.cost - 0.2975) < 1e-9, String(r.totals.cost));
  // $2.50 in, $0.25 cached and $15 out per million, with no separate cache write price
  assert.ok(Math.abs(session("gpt-5.4").totals.cost - 0.13) < 1e-9);
});

test("Claude Code: cache writes kept for an hour cost twice the input price", () => {
  const usage = { input_tokens: 0, cache_creation_input_tokens: 1_000_000, cache_creation: { ephemeral_5m_input_tokens: 400_000, ephemeral_1h_input_tokens: 600_000 }, output_tokens: 0 };
  const r = analyzeSession(jsonl([{ type: "user", message: { content: "hi" } }, { type: "assistant", message: { id: "x", model: "claude-sonnet-4-6", content: [], usage } }]));
  const { input } = getModel("claude-sonnet-4-6")!;
  assert.ok(Math.abs(r.totals.cost - input * (0.4 * 1.25 + 0.6 * 2)) < 1e-9);
});

test("model ids are matched on whole name parts and unknown models are never guessed", () => {
  assert.equal(priceFor("claude-opus-4-8-20261001")?.id, "claude-opus-4-8");
  assert.equal(priceFor("gpt-5.4-mini")?.id, "gpt-5.4-mini");
  assert.equal(priceFor("gpt-5.45"), undefined);
  const r = analyzeSession(jsonl([
    { type: "user", message: { content: "hi" } },
    { type: "assistant", message: { id: "x", model: "some-new-model", content: [], usage: { input_tokens: 10, output_tokens: 10 } } },
  ]));
  assert.equal(r.totals.cost, 0);
  assert.equal(r.totals.unpricedCalls, 1);
});

test("text that is not a session file reads as nothing, with bad lines counted", () => {
  const r = analyzeSession("hello\n{not json\n[1,2]");
  assert.equal(r.agent, "unknown");
  assert.equal(r.turns.length, 0);
  assert.equal(r.skippedLines, 3);
});
