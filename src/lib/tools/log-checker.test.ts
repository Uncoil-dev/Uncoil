import assert from "node:assert/strict";
import test from "node:test";
import { analyzeLog, classifyError, formatMs } from "./log-checker.ts";

const trace = [
  { name: "plan", type: "llm", model: "gpt-4o", usage: { prompt_tokens: 1200, completion_tokens: 150 }, duration_ms: 900, start_time: "2026-10-17T10:00:00Z" },
  { name: "search_web", type: "tool", input: { q: "uncoil pricing" }, duration_ms: 400, start_time: "2026-10-17T10:00:01Z" },
  { name: "search_web", type: "tool", input: { q: "uncoil pricing" }, duration_ms: 420, start_time: "2026-10-17T10:00:02Z" },
  { name: "search_web", type: "tool", input: { q: "uncoil pricing" }, duration_ms: 410, start_time: "2026-10-17T10:00:03Z" },
  { name: "answer", type: "llm", model: "gpt-4o", usage: { prompt_tokens: 5200, completion_tokens: 300 }, duration_ms: 9000, start_time: "2026-10-17T10:00:04Z" },
  { name: "answer", type: "llm", model: "gpt-4o", usage: { prompt_tokens: 5600, completion_tokens: 320 }, duration_ms: 1000, start_time: "2026-10-17T10:00:14Z", status: "error", error: "429 Rate limit reached for gpt-4o" },
];

test("reads a JSON trace, finds failure, repeats, slow step", () => {
  const a = analyzeLog(JSON.stringify(trace));
  assert.equal(a.format, "json-trace");
  assert.equal(a.totals.steps, 6);
  assert.equal(a.totals.errors, 1);
  assert.equal(a.firstFailure?.index, 5);
  const ids = a.findings.map((f) => f.id);
  assert.ok(ids.includes("first-failure"));
  assert.ok(ids.some((i) => i.startsWith("repeat-")));
  assert.ok(ids.some((i) => i.startsWith("slow-4")));
  assert.ok(ids.includes("context-growth"));
  assert.match(a.findings[0].fix ?? "", /rate|queue|slow/i);
  assert.equal(a.totals.wallMs, 14000 + 1000);
});

test("reads a wrapped object, JSON lines and OpenTelemetry", () => {
  assert.equal(analyzeLog(JSON.stringify({ trace: { spans: trace } })).totals.steps, 6);
  assert.equal(analyzeLog(trace.map((t) => JSON.stringify(t)).join("\n")).format, "json-lines");
  const otel = { resourceSpans: [{ scopeSpans: [{ spans: [
    { name: "chat gpt-4o", startTimeUnixNano: "1760695200000000000", endTimeUnixNano: "1760695201500000000", attributes: [{ key: "gen_ai.usage.input_tokens", value: { intValue: 900 } }, { key: "gen_ai.usage.output_tokens", value: { intValue: 80 } }], status: { code: 1 } },
    { name: "tool.run", startTimeUnixNano: "1760695201500000000", endTimeUnixNano: "1760695202000000000", status: { code: 2, message: "Connection refused" } },
  ] }] }] };
  const a = analyzeLog(JSON.stringify(otel));
  assert.equal(a.totals.steps, 2);
  assert.equal(a.totals.inputTokens, 900);
  assert.equal(a.steps[0].durationMs, 1500);
  assert.equal(a.firstFailure?.name, "tool.run");
});

test("reads OpenAI-style messages with a failed tool call", () => {
  const messages = [
    { role: "user", content: "weather in Oslo?" },
    { role: "assistant", content: null, tool_calls: [{ id: "c1", type: "function", function: { name: "get_weather", arguments: '{"city":"Oslo"}' } }] },
    { role: "tool", tool_call_id: "c1", content: "Error: 503 service unavailable" },
    { role: "assistant", content: "Sorry, I could not look that up." },
  ];
  const a = analyzeLog(JSON.stringify(messages));
  assert.equal(a.format, "messages");
  assert.equal(a.firstFailure?.name, "get_weather");
  assert.equal(classifyError(a.firstFailure?.error)?.id, "overloaded");
});

test("reads a plain text log with timestamps", () => {
  const log = [
    "2026-10-17 10:00:00,100 INFO Starting agent run",
    "2026-10-17 10:00:00,900 INFO calling tool: search_docs query=pricing",
    "2026-10-17 10:00:08,900 INFO model gpt-4o prompt_tokens=3000 completion_tokens=200",
    "2026-10-17 10:00:09,100 ERROR Traceback (most recent call last):",
    '  File "agent.py", line 10, in run',
    "ValueError: invalid JSON in tool arguments",
    "2026-10-17 10:00:09,500 INFO Run finished",
  ].join("\n");
  const a = analyzeLog(log);
  assert.equal(a.format, "text-log");
  assert.ok(a.totals.errors >= 1);
  assert.equal(a.steps.find((s) => s.name === "search_docs")?.durationMs, 8000);
  assert.ok(a.findings.some((f) => f.id.startsWith("slow-")));
});

test("detects a loop", () => {
  const steps = Array.from({ length: 8 }, (_, i) => ({ name: i % 2 ? "read_file" : "search", type: "tool", input: { n: i % 2 } }));
  const loops = (value: unknown) => analyzeLog(JSON.stringify(value)).findings.some((f) => f.id === "loop");
  assert.ok(loops(steps));
  assert.ok(loops(steps.map(({ name, type }) => ({ name, type }))));
  assert.ok(!loops(steps.map((step, i) => ({ ...step, input: { path: `${"src/".repeat(200)}${i}.ts` } }))));
});

test("messy and hostile input never throws", () => {
  const inputs = ["", "   ", "{", "[1,2,3]", "null", '"just a string"', "{\"a\":[]}", "\u0000\u0001", "x".repeat(100000), "[[[[[[[[", '[{"name":null,"duration":"abc","usage":5}]', '{"steps":[{"error":false,"status":{"code":"weird"}}]}', "ERROR\n\n\nERROR"];
  for (const input of inputs) assert.doesNotThrow(() => analyzeLog(input), input.slice(0, 20));
  assert.equal(analyzeLog("").format, "empty");
  assert.equal(analyzeLog("{\"a\":[]}").totals.steps, 0);
});

test("a healthy trace reports no problems", () => {
  const a = analyzeLog(JSON.stringify([{ name: "a", type: "llm", model: "x", usage: { prompt_tokens: 100, completion_tokens: 10 }, duration_ms: 100 }, { name: "b", type: "tool", duration_ms: 90 }]));
  assert.equal(a.totals.errors, 0);
  assert.equal(a.findings[0].id, "clean");
});

test("formatMs carries rounded seconds into the minute count", () => {
  assert.equal(formatMs(119_700), "2 min 0 s");
  assert.equal(formatMs(125_000), "2 min 5 s");
  assert.equal(formatMs(60_000), "1 min 0 s");
});

const jsonLines = (rows: unknown[]) => rows.map((row) => JSON.stringify(row)).join("\n");

/** One coding agent session: a reply split over two lines, a command that failed, one that worked and a file whose text mentions errors. */
const session = [
  { type: "summary", summary: "Fix the tests" },
  { type: "user", timestamp: "2026-12-30T10:00:00Z", message: { role: "user", content: "Run the tests" } },
  { type: "assistant", timestamp: "2026-12-30T10:00:03Z", message: { id: "m1", role: "assistant", model: "claude-opus-5-6", usage: { input_tokens: 900, output_tokens: 40 }, content: [{ type: "text", text: "Running them." }] } },
  { type: "assistant", timestamp: "2026-12-30T10:00:03Z", message: { id: "m1", role: "assistant", model: "claude-opus-5-6", usage: { input_tokens: 900, output_tokens: 40 }, content: [{ type: "tool_use", id: "t1", name: "Bash", input: { command: "npm test" } }] } },
  { type: "user", timestamp: "2026-12-30T10:00:08Z", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", is_error: true, content: "Exit code 1\n2 tests failed" }] } },
  { type: "assistant", timestamp: "2026-12-30T10:00:10Z", message: { id: "m2", role: "assistant", model: "claude-opus-5-6", usage: { input_tokens: 1000, output_tokens: 30 }, content: [{ type: "tool_use", id: "t2", name: "Read", input: { file_path: "a.ts" } }] } },
  { type: "user", timestamp: "2026-12-30T10:00:11Z", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "t2", content: "throw new Error('invalid user, not found')" }] } },
];

test("finds the failed command inside a coding agent session", () => {
  const a = analyzeLog(jsonLines(session));
  assert.equal(a.format, "messages");
  assert.deepEqual(a.steps.map((s) => s.name), ["assistant reply", "Bash", "assistant reply", "Read"]);
  assert.equal(a.totals.errors, 1);
  assert.equal(a.firstFailure?.name, "Bash");
  assert.match(a.firstFailure?.error ?? "", /2 tests failed/);
  assert.equal(a.firstFailure?.durationMs, 5000);
  assert.equal(a.totals.inputTokens, 1900);
  assert.equal(a.steps[0].model, "claude-opus-5-6");
});

test("says how many cached prompt tokens the totals leave out", () => {
  const a = analyzeLog(JSON.stringify([{ role: "assistant", content: "hi", usage: { input_tokens: 5, output_tokens: 2, cache_read_input_tokens: 9000 } }]));
  assert.equal(a.totals.inputTokens, 5);
  assert.ok(a.notes.some((n) => n.includes("9,000 cached prompt tokens")));
});

test("still reads a session whose first line was cut off", () => {
  const a = analyzeLog(jsonLines(session).slice(12));
  assert.equal(a.firstFailure?.name, "Bash");
  assert.ok(a.notes.some((n) => n.startsWith("1 line was cut off")));
});

test("reads a failed model call and a run that ended on its turn limit", () => {
  const a = analyzeLog(jsonLines([
    { type: "assistant", isApiErrorMessage: true, message: { role: "assistant", content: [{ type: "text", text: "API Error: 529 overloaded" }] } },
    { type: "result", subtype: "error_max_turns", is_error: true },
  ]));
  assert.deepEqual(a.steps.map((s) => s.error), ["API Error: 529 overloaded", "error_max_turns"]);
});

test("reads function calls whose output carries an exit code", () => {
  const call = (id: string, command: string) => ({ timestamp: "2026-12-30T10:00:00Z", type: "response_item", payload: { type: "function_call", name: "shell", arguments: JSON.stringify({ command }), call_id: id } });
  const output = (id: string, text: string) => ({ timestamp: "2026-12-30T10:00:02Z", type: "response_item", payload: { type: "function_call_output", call_id: id, output: text } });
  const a = analyzeLog(jsonLines([
    { type: "session_meta", payload: { id: "s" } },
    call("c1", "cat errors.md"), output("c1", "Exit code: 0\nOutput:\nError: not found means a missing page"),
    call("c2", "npm test"), output("c2", JSON.stringify({ output: "2 failed", metadata: { exit_code: 1 } })),
    call("c3", "npm run lint"), output("c3", "Process exited with code 2\nOutput:\nlint broke"),
  ]));
  assert.deepEqual(a.steps.map((s) => [s.name, s.status]), [["shell", "ok"], ["shell", "error"], ["shell", "error"]]);
});

test("reads chat messages saved one per line, and failed tool parts", () => {
  const openai = [
    { role: "assistant", content: null, tool_calls: [{ id: "c1", function: { name: "refund", arguments: "{}" } }] },
    { role: "tool", tool_call_id: "c1", content: "Error: card expired" },
  ];
  assert.equal(analyzeLog(jsonLines(openai)).firstFailure?.name, "refund");
  const parts = [
    { role: "assistant", content: [{ type: "tool-call", toolCallId: "c1", toolName: "refund", input: { id: 1 } }] },
    { role: "tool", content: [{ type: "tool-result", toolCallId: "c1", toolName: "refund", output: { type: "error-text", value: "card expired" } }] },
  ];
  assert.equal(analyzeLog(JSON.stringify(parts)).firstFailure?.error, "card expired");
  const ui = [{ role: "assistant", parts: [{ type: "text", text: "Looking" }, { type: "tool-refund", toolCallId: "c1", state: "output-error", input: { id: 1 }, errorText: "card expired" }] }];
  assert.equal(analyzeLog(JSON.stringify(ui)).firstFailure?.name, "refund");
});

test("never says all is well when the log marks an error it could not place", () => {
  const a = analyzeLog(JSON.stringify([{ name: "a", type: "tool", data: { deep: { is_error: true } } }, { name: "b", type: "tool" }]));
  assert.equal(a.totals.errors, 0);
  assert.deepEqual(a.findings.map((f) => f.id), ["unplaced-error"]);
});

test("does not call a working session or a conversation a loop", () => {
  const turn = (i: number) => [
    { type: "assistant", message: { role: "assistant", content: [{ type: "text", text: "Next file" }, { type: "tool_use", id: `r${i}`, name: "Read", input: { file: `${i}.ts` } }] } },
    { type: "assistant", message: { role: "assistant", content: [{ type: "tool_use", id: `e${i}`, name: "Edit", input: { file: `${i}.ts` } }] } },
  ];
  const chat = Array.from({ length: 4 }, (_, i) => [{ role: "user", content: `Question ${i}` }, { role: "assistant", content: `Answer ${i}` }]).flat();
  for (const log of [jsonLines([0, 1, 2, 3, 4].flatMap(turn)), JSON.stringify(chat)]) assert.ok(!analyzeLog(log).findings.some((f) => f.id === "loop"));
});

test("reads a reply written over many lines quickly", () => {
  const line = { type: "assistant", message: { id: "m1", role: "assistant", content: [{ type: "text", text: "a" }] } };
  const started = performance.now();
  assert.equal(analyzeLog(jsonLines(Array(20_000).fill(line))).steps.length, 1);
  assert.ok(performance.now() - started < 3_000);
});
