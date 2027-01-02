import assert from "node:assert/strict";
import test from "node:test";
import { adviceFor, analyzeLog, classifyError, formatMs } from "./log-checker.ts";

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

const crash = `Traceback (most recent call last):
  File "/app/agent.py", line 84, in <module>
    main()
  File "/app/agent.py", line 48, in run_agent
    args = json.loads(call.function.arguments)
           ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
  File "/usr/lib/python3.12/json/decoder.py", line 337, in decode
    obj, end = self.raw_decode(s, idx=_w(s, 0).end())
json.decoder.JSONDecodeError: Unterminated string starting at: line 1 column 15 (char 14)`;

test("reads a Python crash as one step, with its last line and the place in the person's own code", () => {
  const a = analyzeLog(crash);
  assert.equal(a.steps.length, 1);
  assert.equal(a.firstFailure?.name, "run_agent, agent.py line 48");
  assert.match(a.firstFailure?.error ?? "", /^json\.decoder\.JSONDecodeError: Unterminated/);

  const logged = analyzeLog(`2026-12-30 14:02:13 INFO calling tool lookup_order\n2026-12-30 14:02:43 ERROR tool lookup_order failed\n${crash}\n\nThe above exception was the direct cause of the following exception:\n\nTraceback (most recent call last):\n  File "/app/tools.py", line 22, in lookup_order\n    raise ToolError("bad arguments") from exc\nToolError: bad arguments\n2026-12-30 14:02:44 INFO run finished`);
  assert.deepEqual(logged.steps.map((s) => s.status), ["error", "ok"]);
  assert.equal(logged.firstFailure?.durationMs, 30_000);
  assert.equal(logged.firstFailure?.name, "lookup_order");
  assert.match(logged.firstFailure?.error ?? "", /^ToolError: bad arguments \(first error: json\.decoder/);

  const group = analyzeLog(`  + Exception Group Traceback (most recent call last):\n  |   File "/app/mcp.py", line 30, in <module>\n  |     asyncio.run(main())\n  | ExceptionGroup: unhandled errors in a TaskGroup (1 sub-exception)\n  +-+---------------- 1 ----------------\n    | Traceback (most recent call last):\n    |   File "/app/mcp.py", line 22, in main\n    |     await session.initialize()\n    | mcp.shared.exceptions.McpError: Connection closed\n    +------------------------------------`);
  assert.equal(group.steps.length, 1);
  assert.equal(group.firstFailure?.error, "mcp.shared.exceptions.McpError: Connection closed");
});

test("reads a Node crash as one step", () => {
  const a = analyzeLog(`calling tool: searchDocs\nfile:///app/node_modules/ai/dist/index.mjs:300\n      throw new InvalidToolArgumentsError({\n            ^\n\nAI_InvalidToolArgumentsError: Invalid arguments for tool createTicket: Type validation failed\nError message: body is required\n    at executeTools (file:///app/node_modules/ai/dist/index.mjs:4012:13)\n    at async main (file:///app/agent.mjs:9:3) {\n  toolName: 'createTicket'\n}\n\nNode.js v22.11.0`);
  assert.deepEqual(a.steps.map((s) => [s.name, s.status]), [["searchDocs", "ok"], ["createTicket", "error"]]);
});

test("names the failed step inside nested runs, not the run around it", () => {
  const nested = { name: "agent", run_type: "chain", error: "run failed", child_runs: [{ name: "tools", run_type: "chain", error: null, child_runs: [{ name: "run_sql", run_type: "tool", error: "relation churn does not exist", child_runs: [] }] }] };
  const a = analyzeLog(JSON.stringify(nested));
  assert.equal(a.firstFailure?.name, "run_sql");
  assert.equal(a.totals.errors, 2);
  const flat = [{ span_id: "a", name: "agent", status: "error", error: "refund failed" }, { span_id: "b", parent_id: "a", name: "refund", type: "tool", error: "HTTP 500" }];
  assert.equal(analyzeLog(JSON.stringify(flat)).firstFailure?.name, "refund");
});

test("reads LangGraph messages, saved or printed", () => {
  const saved = [{ type: "human", content: "Who churned?" }, { type: "ai", content: "", tool_calls: [{ name: "run_sql", args: { q: 1 }, id: "c1" }] }, { type: "tool", name: "run_sql", tool_call_id: "c1", status: "error", content: "no such table" }];
  assert.equal(analyzeLog(JSON.stringify({ messages: saved })).firstFailure?.error, "no such table");

  const block = (id: string) => `================================== Ai Message ==================================\nTool Calls:\n  run_sql (${id})\n Call ID: ${id}\n  Args:\n    query: SELECT 1\n================================= Tool Message =================================\nName: run_sql\n\nError: no such table\n`;
  const printed = analyzeLog(`${block("c1")}${block("c2")}Traceback (most recent call last):\n  File "/app/graph.py", line 40, in <module>\n    graph.invoke(inputs)\nlanggraph.errors.GraphRecursionError: Recursion limit of 25 reached`);
  assert.deepEqual(printed.steps.filter((s) => s.kind === "tool").map((s) => [s.name, s.status, s.inputKey]), [["run_sql", "error", "query: SELECT 1"], ["run_sql", "error", "query: SELECT 1"]]);
  assert.equal(classifyError(printed.steps.at(-1)?.error)?.id, "steps");
});

test("reads a copied coding agent screen", () => {
  const a = analyzeLog(`● I'll run the tests.\n\n● Bash(npm test)\n  ⎿  Error: Exit code 1\n     TypeError: price is undefined\n\n● Read(src/cart.ts)\n  ⎿  Read 84 lines of error handling`);
  assert.deepEqual(a.steps.map((s) => [s.name, s.status]), [["assistant reply", "ok"], ["Bash", "error"], ["Read", "ok"]]);
});

test("reads single OpenAI replies, error bodies and message lists printed by Python", () => {
  const cut = { choices: [{ message: { role: "assistant", content: "The" }, finish_reason: "length" }], model: "gpt-4o" };
  assert.equal(classifyError(analyzeLog(JSON.stringify(cut)).firstFailure?.error)?.id, "cut");
  assert.equal(classifyError(analyzeLog('{"error":{"message":"maximum context length is 128000 tokens"}}').firstFailure?.error)?.id, "context");
  const printed = analyzeLog(`[{'role': 'assistant', 'content': None, 'tool_calls': [{'id': 'c1', 'function': {'name': 'refund', 'arguments': '{"id": 1}'}}]}, {'role': 'tool', 'tool_call_id': 'c1', 'content': "{'error': 'can\\'t refund'}"}]`);
  assert.equal(printed.firstFailure?.name, "refund");
});

test("does not call settings, row counts and empty error fields failures", () => {
  const calm = analyzeLog(`INFO agent started, timeout=30s max_retries=3\nINFO tool read_errors ok: 502 rows\nINFO answer sent: "There were 3 failed payments"\nINFO tool search returned 500 results`);
  assert.equal(calm.totals.errors, 0);
  const messages = [{ role: "assistant", tool_calls: [{ id: "c", function: { name: "lookup", arguments: "{}" } }] }, { role: "tool", tool_call_id: "c", content: '{"error": null, "rows": 3}' }];
  assert.equal(analyzeLog(JSON.stringify(messages)).totals.errors, 0);
  assert.equal(analyzeLog('INFO:httpx:HTTP Request: POST /v1 "HTTP/1.1 500 Internal Server Error"').totals.errors, 1);
  assert.equal(analyzeLog("ValueError: amount must be greater than 0\ndone").totals.errors, 1);
});

test("gives advice that fits the error", () => {
  assert.equal(classifyError("Error code: 429 - insufficient_quota")?.id, "quota");
  assert.equal(classifyError("tool failed: connection refused")?.id, "connection");
  assert.equal(classifyError("'tool_calls' must be followed by tool messages")?.id, "history");
});

/** The failed steps of a log, as name and error. */
const failures = (log: string) => analyzeLog(log).steps.filter((s) => s.status === "error").map((s) => `${s.name} <- ${s.error}`);

test("reads a crash through what other programs print around each line", () => {
  const crashed = ["starting agent", "Traceback (most recent call last):", '  File "/app/agent.py", line 12, in plan', "    raise KeyError(name)", "KeyError: 'city'", "done"];
  const around: Array<[string, (line: string) => string]> = [
    ["docker compose", (l) => `agent-1  | ${l}`],
    ["container time", (l) => `2026-03-01T10:00:00.123456789Z ${l}`],
    ["journald", (l) => `Mar 01 10:00:00 box agent[412]: ${l}`],
    ["process of a server", (l) => `(EngineCore pid=88) ERROR 03-01 10:00:00 [core.py:140] ${l}`],
    ["pod and container", (l) => `agent-7f9c-x2 agent ${l}`],
    ["time and tab", (l) => `2026-03-01T10:00:00.123Z\t${l}`],
    ["colours", (l) => `\u001b[31m${l}\u001b[0m`],
  ];
  for (const [name, wrap] of around) {
    const a = analyzeLog(crashed.map(wrap).join("\n"));
    const crash = a.steps.find((s) => s.name === "plan, agent.py line 12");
    assert.equal(crash?.error, "KeyError: 'city'", name);
  }
  const build = analyzeLog("run\ttest\t2026-03-01T10:00:00.1Z \u001b[36;1mif [ failed ]; then echo error; fi\u001b[0m\nrun\ttest\t2026-03-01T10:00:01.1Z all steps finished");
  assert.equal(build.totals.errors, 0);
});

test("keeps the parts of one error together", () => {
  const one: Record<string, [string, RegExp]> = {
    notebook: [`---------------------------------------------------------------------------\nValueError                                Traceback (most recent call last)\nCell In[4], line 7\n----> 7 agent.run("x")\n\nValueError: no city given`, /^notebook cell 4, line 7 <- ValueError: no city given$/],
    "message above the crash": [`2026-03-01 10:00:00 ERROR Error in callback\nhandle: <Handle done()>\nTraceback (most recent call last):\n  File "/app/a.py", line 3, in go\n    run()\nTimeoutError: took 10 s`, /TimeoutError: took 10 s$/],
    "head of the crash missing": [`ERROR [agent] The model did not answer\n  File "/app/a.py", line 3, in go\n    run()\nRuntimeError: Error code: 400`, /RuntimeError: Error code: 400$/],
    "blank line under the message": [`Error: While importing 'app', an error was raised:\n\nTraceback (most recent call last):\n  File "/app/a.py", line 3, in go\n    import b\nImportError: cannot import name 'b' from 'c'`, /cannot import name 'b'/],
    "end of a longer crash": [`The above exception was the direct cause of the following exception:\n\nTraceback (most recent call last):\n  File "/app/a.py", line 3, in go\n    run()\nRuntimeError: step plan failed`, /^go, a.py line 3 <- RuntimeError: step plan failed$/],
    java: [`java.lang.IllegalStateException: tool call failed\n    at com.shop.Agent.run(Agent.java:20)\nCaused by: java.net.ConnectException: Connection refused\n    ... 12 more`, /cause: java\.net\.ConnectException: Connection refused/],
    ".net": [`Unhandled exception. System.InvalidOperationException: bad tool type\n   at Shop.Agent.Run() in C:\\src\\Agent.cs:line 9\n--- End of stack trace from previous location ---\n   at Program.Main()`, /bad tool type$/],
    "brackets over lines": [`openai.BadRequestError: Error code: 400 - {'error': {'message':\n'{"error":{"type":"invalid_request_error",\n"message":"messages must not be empty"}}'}}`, /messages must not be empty/],
    "advice to retry": ["Ran into this error: Server error: Internal Server Error.\nPlease retry if you think this error is temporary.", /Internal Server Error/],
  };
  for (const [name, [log, expected]] of Object.entries(one)) {
    const found = failures(log);
    assert.equal(found.length, 1, `${name}: ${found.join(" || ")}`);
    assert.match(found[0], expected, name);
  }
});

test("names the failed tool in logs of agent frameworks", () => {
  assert.equal(analyzeLog(`[tool/error] [1:chain:AgentExecutor > 3:tool:find_order] [12ms] Tool run errored with error: "no such order"`).firstFailure?.name, "find_order");
  assert.equal(analyzeLog(`---------- ToolCallExecutionEvent (helper) ----------\n[FunctionExecutionResult(content='Error: no such city', name='get_weather', call_id='1', is_error=True)]`).firstFailure?.name, "get_weather");
  const thoughts = analyzeLog("Thought: my last search failed, so I look it up\nAction: find_order\nAction Input: 12\nObservation: Error: no such order\nThought: The tool failed again");
  assert.deepEqual(thoughts.steps.filter((s) => s.status === "error").map((s) => [s.name, s.error]), [["find_order", "Observation: Error: no such order"]]);
  assert.deepEqual(failures("● /model local\n  ⎿  Failed to switch model: 400"), ["tool result <- Failed to switch model: 400"]);
});

test("reads the error out of JSON that other tools write", () => {
  const n8n = { errorMessage: "Bad request", errorDescription: "city is missing", n8nDetails: { nodeName: "Get weather" } };
  assert.deepEqual(failures(JSON.stringify(n8n)), ["Get weather <- Bad request: city is missing"]);
  const event = { name: "exception", attributes: { "exception.type": "ValueError", "exception.message": "no city given" } };
  assert.match(failures(JSON.stringify(event))[0], /no city given/);
  assert.equal(failures(jsonLines([{ level: 30, msg: "started" }, { level: 50, msg: "search stopped" }]))[0], "search stopped <- search stopped");
  assert.equal(failures(jsonLines([{ level: 40, msg: "slow reply" }, { level: 40, msg: "Server error for model a" }])).length, 1);
  assert.equal(failures(jsonLines([{ tool: "bash", exit_code: 0 }, { tool: "bash", exit_code: 2, stderr: "no space left" }]))[0], "bash <- no space left");
});

test("picks the failure that says why over the line that only says something failed", () => {
  assert.match(analyzeLog("Status: Failed\nretrying\nRuntimeError: Error code: 401 - bad key").firstFailure?.error ?? "", /401/);
  assert.match(analyzeLog("ERROR tool find_order failed: no such order\nRuntimeError: agent gave up").firstFailure?.name ?? "", /find_order/);
});

test("does not call words about errors failures", () => {
  const calm = [
    `INFO reply: "the payment failed twice"`,
    "INFO     [agent] Memory: I tried the list but it failed. I will scroll down.",
    "LiteLLM.Info: If you need to debug this error, use `litellm._turn_on_debug()'.",
    "/app/lib/history.py:24: RuntimeWarning: Failed to trim messages, keeping all of them",
    "$ npm test | grep error",
    "## What the error means",
    "GET http://localhost:500/health ok",
  ];
  for (const line of calm) assert.equal(analyzeLog(`${line}\nrun finished`).totals.errors, 0, line);
  assert.equal(analyzeLog(`INFO reply: {"error": "not allowed"}\nrun finished`).totals.errors, 1);
  assert.equal(analyzeLog("npm ERR! missing script: agent\nrun finished").totals.errors, 1);
  assert.equal(analyzeLog("INFO     [agent] Eval: Failed - the button did not open the list\nrun finished").totals.errors, 1);
});

test("gives advice that fits errors people paste often", () => {
  const cases: Array<[string, string | undefined]> = [
    ["ModuleNotFoundError: No module named 'agents'", "install"],
    ["PermissionError: [Errno 13] Permission denied: '/data'", "file-access"],
    ["Tool find_city not found", "tool-missing"],
    ["Exceeded 8 tool roundtrips", "steps"],
    ["length of prompt_tokens (900) must be less than max_seq_len (800)", "context"],
    ["stream disconnected before completion", "connection"],
    ["Invalid value: 'image'. Supported values are: 'text' and 'refusal'.", "schema"],
    ["cannot open settings.json", undefined],
    ["score 0.403", undefined],
  ];
  for (const [error, id] of cases) assert.equal(classifyError(error)?.id, id, error);
});

test("reads very long lines and many crashes quickly", () => {
  const started = performance.now();
  for (const text of ["timeout".repeat(100_000), "ERROR the same long failure again\n".repeat(60_000), `INFO "${"a".repeat(500_000)}`, "error: {[\n".repeat(30_000), 'Traceback (most recent call last):\n  File "a.py", line 1, in x\nValueError: y\n\n'.repeat(10_000), 'Traceback (most recent call last):\n  File "a.py", line 1, in x\nValueError: y\n\nDuring handling of the above exception, another exception occurred:\n\n'.repeat(8_000)]) analyzeLog(text);
  assert.ok(performance.now() - started < 3_000);
});

/** A chat in which one tool gave this answer. */
const toolSaid = (content: string) => analyzeLog(JSON.stringify([{ role: "assistant", tool_calls: [{ id: "c", function: { name: "pay", arguments: "{}" } }] }, { role: "tool", tool_call_id: "c", content }]));

test("reads a short error a tool gave back, but not a failure inside the data it looked up", () => {
  for (const said of ["403 Forbidden", "File not found: a.txt", "The request timed out after 30s", "quota exceeded", "You are unauthorized to do this", "<html>404 Not Found</html>", '{"result":"timeout"}', '{"msg":"rate limit"}', '{"errors":[{"message":"no such field"}],"data":null}', "Request failed with status code 503"]) assert.equal(toolSaid(said).firstFailure?.name, "pay", said);
  for (const said of ['{"payments":[{"id":1,"status":"failed"},{"id":2,"status":"paid"}]}', "Lint finished: no errors found.", "src/not-found.ts", '{"errors":[],"data":{}}']) assert.equal(toolSaid(said).totals.errors, 0, said);
});

test("finds failures on calm log lines", () => {
  for (const said of ['tool pay result {"status":"error","msg":"declined"}', 'tool pay response: "401 Unauthorized"', 'tool pay -> "request timed out"', 'message="tool failed"', "tool pay returned 'TimeoutError: 30s'", "fatal: not a git repo", "provider overloaded", "response 429", "token limit: 8192 exceeded", "rate_limit: 429"]) assert.equal(analyzeLog(`INFO start\nINFO ${said}\nINFO done`).totals.errors, 1, said);
});

test("says so when a step only mentions a failure", () => {
  for (const log of ["INFO start\nINFO pay 500\nINFO done", 'INFO start\nINFO user wrote: "my payment failed twice"\nINFO done']) {
    const a = analyzeLog(log);
    assert.equal(a.firstFailure, undefined);
    assert.deepEqual(a.findings.filter((f) => f.severity !== "tip").map((f) => [f.id, f.stepIndexes]), [["mentioned-failure", [1]]]);
  }
  assert.ok(!analyzeLog("INFO start, timeout=30s\nINFO tool rows ok: 502 rows\nINFO done").findings.some((f) => f.id === "mentioned-failure"));
});

test("reads a crash that was shortened before it was pasted", () => {
  assert.equal(analyzeLog("Traceback (most recent call last):\n...\napp.errors.PlanError: no plan left").firstFailure?.error, "app.errors.PlanError: no plan left");
  assert.equal(analyzeLog("Traceback (most recent call last):\n...\napp.errors.PlanError: no plan left").firstFailure?.name, "app.errors.PlanError");
  assert.equal(analyzeLog('  File "/app/a.py", line 3, in send\n    raise QueueClosed\napp.queue.QueueClosed').firstFailure?.error, "app.queue.QueueClosed at: raise QueueClosed");
  assert.equal(analyzeLog('+ Exception Group Traceback (most recent call last):\n  ...\n  | ExceptionGroup: 1 sub-exception\n  +-+---------------- 1 ----------------\n    |   File "/app/a.py", line 3, in go\n    |     run()\n    | ValueError: no city').firstFailure?.error, "ValueError: no city");
  assert.match(analyzeLog('File "/app/a.py", line 3, in go\n    run()\n  File "/app/b.py", line 9, in run').notes.join(" "), /middle of a crash/);
  // The exception can also stand above its frames.
  assert.equal(analyzeLog('2026-03-01 10:00:00 ERROR Task exception was never retrieved\nRuntimeError: no lock held\n  File "/app/a.py", line 503, in go\n    run()\n2026-03-01 10:00:01 INFO done').totals.errors, 1);
});

test("shows the line behind an exception that has no message", () => {
  assert.equal(analyzeLog('Traceback (most recent call last):\n  File "/app/a.py", line 3, in <module>\n    assert total == 3\n           ^^^^^^^^^^\nAssertionError').firstFailure?.error, "AssertionError at: assert total == 3");
});

test("reads Rust and Go panics as one step", () => {
  const rust = analyzeLog("loading\n\nthread 'main' (41) panicked at src/plan.rs:12:5:\nno step left\nnote: run with `RUST_BACKTRACE=1` environment variable to display a backtrace\nbye");
  assert.deepEqual(rust.steps.map((s) => s.status), ["ok", "error", "ok"]);
  assert.deepEqual([rust.firstFailure?.name, rust.firstFailure?.error], ["plan.rs line 12", "no step left"]);
  const go = analyzeLog("loading\npanic: assignment to entry in nil map\n\ngoroutine 1 [running]:\nmain.plan(0x1)\n\t/app/plan.go:12 +0x1d\nmain.main()\n\t/app/main.go:8 +0x1d\nexit status 2");
  assert.deepEqual(go.steps.map((s) => s.status), ["ok", "error"]);
  assert.deepEqual([go.firstFailure?.name, go.firstFailure?.error], ["plan.go line 12", "panic: assignment to entry in nil map"]);
});

test("does not believe the word error when a program puts it on every line", () => {
  const all = ["starting", "checking files", "3 files checked", "installing", "finished"];
  const calm = analyzeLog(all.map((l, i) => `10:00:0${i} ERROR ${l}`).join("\n"));
  assert.equal(calm.totals.errors, 0);
  const failed = analyzeLog([...all.slice(0, 4), "connection refused"].map((l, i) => `10:00:0${i} ERROR ${l}`).join("\n"));
  assert.match(failed.firstFailure?.error ?? "", /connection refused/);
  assert.equal(failed.totals.errors, 1);
});

test("counts a failure once when it is printed again, and looks past warnings and bare status lines", () => {
  assert.equal(analyzeLog("ValueError: the city of this order is missing\nAgentError: step failed: the city of this order is missing").totals.errors, 1);
  assert.match(analyzeLog("warning: signal handler failed: Invalid argument\nbuilding\nError: plan.json: Open failed").firstFailure?.error ?? "", /plan\.json/);
  assert.match(analyzeLog('HTTP 403\n{"error":{"message":"No usable credential for provider a"}}').firstFailure?.error ?? "", /No usable credential/);
  assert.equal(analyzeLog(JSON.stringify({ type: "tool_result", is_error: true, content: "no callback given" })).firstFailure?.error, "no callback given");
  assert.match(analyzeLog("device_run: Exit code 255 (no output)\nstarted").firstFailure?.error ?? "", /255/);
  assert.equal(analyzeLog("INFO start\nSorry, could not call the tool\nINFO done").findings[0].id, "mentioned-failure");
});

test("gives no advice on a bug in the code, and none because of a file name or a line number", () => {
  const cases: Array<[string, string | undefined]> = [
    ["AttributeError: 'NoneType' object has no attribute 'json'", undefined],
    ["TypeError: unsupported operand type(s) for +: 'NoneType' and 'str'", undefined],
    ['RuntimeError: no lock held File "/app/schema.py", line 503, in go', undefined],
    ["refresh FileNotFoundError", "not-found"],
    ['{"jsonrpc":"2.0","error":{"message":"Session not found"}}', "not-found"],
    ["Permission denied @ dir_initialize - /data", "file-access"],
    ["Free usage limit reached", "quota"],
    ["The server is busy. Please try again later.", "overloaded"],
    ["ConnectError: All connection attempts failed", "connection"],
    ["output_config: Extra inputs are not permitted", "schema"],
  ];
  for (const [error, id] of cases) assert.equal(classifyError(error)?.id, id, error);
});

test("times a tool call until its result, a model request until its answer, and points out an answer given after a failure", () => {
  const post = 'INFO httpx: HTTP Request: POST https://api.openai.com/v1/chat/completions "HTTP/1.1 200 OK"';
  const a = analyzeLog([
    "2026-03-01 10:00:00,000 INFO agent: started",
    `2026-03-01 10:00:01,000 ${post}`,
    '2026-03-01 10:00:01,100 INFO agent: tool_call find_customer {"id": 1}',
    "2026-03-01 10:00:01,400 INFO agent: tool_result find_customer []",
    `2026-03-01 10:00:03,400 ${post}`,
    '2026-03-01 10:00:03,500 INFO agent: tool_call send_refund {"customer": null}',
    "2026-03-01 10:00:03,700 ERROR agent: tool send_refund failed",
    "ValueError: customer is required",
    `2026-03-01 10:00:08,700 ${post}`,
    "2026-03-01 10:00:08,800 INFO agent: final answer: Your refund was sent",
  ].join("\n"));
  assert.deepEqual(a.steps.slice(1, 6).map((s) => [s.name, s.kind, s.status, s.durationMs]), [
    ["api.openai.com", "llm", "ok", 1000], ["find_customer", "tool", "ok", 300], ["api.openai.com", "llm", "ok", 2000], ["send_refund", "tool", "error", 200], ["api.openai.com", "llm", "ok", 5000],
  ]);
  assert.deepEqual(a.findings.find((f) => f.id === "answer-after-failure")?.stepIndexes, [4, 6]);
  // A later call that worked means the agent had something to answer with.
  const calls = (...results: string[]) => JSON.stringify([...results.flatMap((content, i) => [{ role: "assistant", tool_calls: [{ id: `c${i}`, function: { name: "pay", arguments: `{"try":${i}}` } }] }, { role: "tool", tool_call_id: `c${i}`, content }]), { role: "assistant", content: "Paid" }]);
  const ids = (log: string) => analyzeLog(log).findings.map((f) => f.id);
  assert.ok(ids(calls("Error: declined")).includes("answer-after-failure"));
  assert.ok(!ids(calls("Error: declined", "paid")).includes("answer-after-failure"));
});

test("reads a crash with a changed head, a missing head or a pasted note in it", () => {
  const crash = (head: string, middle = "") => failures(`${head}\n${middle}  File "/app/a.py", line 3, in go\n    run()\nValueError: no city`);
  for (const head of ["Traceback (most recent call last), own frames only:", "Traceback (key frames):"]) assert.deepEqual(crash(head), ["go, a.py line 3 <- ValueError: no city"], head);
  assert.deepEqual(crash("Traceback (most recent call last):", "<... skipped many lines>\n"), ["go, a.py line 3 <- ValueError: no city"]);
  const chained = failures('ERROR plan failed\nTraceback (most recent call last):\n  File "/app/a.py", line 3, in go\n    yield step\nGeneratorExit\n\nDuring handling of the above exception, another exception occurred:\n  File "/app/b.py", line 9, in stop\n    reset()\nValueError: made in another context');
  assert.equal(chained.length, 1);
  assert.match(chained[0], /ValueError: made in another context/);
  assert.match(failures('Traceback (most recent call last):\n  File "/app/a.py", line 3, in go\n      ValueError: Tool pay not found.\nAvailable tools: refund')[0], /<- ValueError: Tool pay not found/);
  const java = failures("com.shop.PlanException: no plan\n    at com.shop.Agent.run(Agent.java:20)\n    ...\nCaused by: java.lang.NoClassDefFoundError: com/shop/Step\n    at com.shop.Plan.go(Plan.java:3)");
  assert.equal(java.length, 1);
  assert.match(java[0], /cause: java\.lang\.NoClassDefFoundError/);
});

test("reads the error of a failed test run, and takes advice from the cause", () => {
  assert.match(analyzeLog("app/a.py:3: in go\n    run()\nE   app.errors.PlanError: no plan left\n==== short test summary info ====\nERROR tests/test_a.py").firstFailure?.error ?? "", /no plan left/);
  assert.equal(adviceFor("BeanCreationException: cannot make the client (cause: java.net.ConnectException)")?.id, "connection");
  assert.equal(adviceFor("RuntimeError: gave up (first error: ModuleNotFoundError: No module named 'a')")?.id, "install");
});

test("does not read calm status lines, notes and text about errors as failures", () => {
  const calm = ['time=2026-03-01T10:00:00Z level=INFO msg="waiting for the model" status="server error"', "#   run invalid input twice", "The message of an exception is written for developers", "Error handling is set to send the message to the model"];
  for (const line of calm) assert.equal(analyzeLog(`${line}\nrun finished`).totals.errors, 0, line);
  const offline = analyzeLog("2026-03-01T10:00:00Z WARN link attempt 4 failed: Error: The host is offline.\n2026-03-01T10:00:01Z INFO link peer state: failed");
  assert.match(offline.firstFailure?.error ?? "", /host is offline/);
  assert.equal(analyzeLog(JSON.stringify({ status: "error", error: "Unknown agent id", role: "cursor" })).firstFailure?.error, "Unknown agent id");
});

test("reads exceptions printed in other ways", () => {
  for (const line of ['IssuerMismatchError (kind "metadata"): issuer differs', "ToolCallError | retries: 1", 'AggregateError "" ECONNREFUSED ::1:1025', "worker 12 stopped: SIGKILL", "/app/plan.rb:12:in 'Plan#go': no step left (Plan::EmptyError)"]) assert.equal(analyzeLog(`started\n${line}\nbye`).totals.errors, 1, line);
  const ruby = analyzeLog("/app/plan.rb:12:in 'Plan#go': no step left (Plan::EmptyError)\n\tfrom /app/main.rb:3:in '<main>'");
  assert.equal(ruby.steps.length, 1);
  const task = failures("Task exception was never retrieved\nfuture: <Task finished coro=<go() done>\n         exception=LinkError('link is closed')>\n  File \"/app/a.py\", line 3, in go\n    send()");
  assert.equal(task.length, 1);
  assert.match(task[0], /link is closed/);
  const notebook = analyzeLog("LinkStatusError                     Traceback (most recent call last)\n...\n\nRequestError: unknown field a");
  assert.equal(notebook.firstFailure?.error, "RequestError: unknown field a");
  const wrapped = analyzeLog('app.RequestError: temperature is not allowed\n\nThe above exception was the direct cause of the following exception:\n\nTraceback (most recent call last):\n  File "/app/a.py", line 3, in go\n    raise PlanError from exc\napp.PlanError');
  assert.equal(wrapped.totals.errors, 1);
  assert.match(wrapped.firstFailure?.error ?? "", /first error: app\.RequestError: temperature is not allowed/);
});

test("finds an error deep inside JSON, and in a single result", () => {
  assert.match(analyzeLog(JSON.stringify({ update: "info", _meta: { agent: { error: { code: -32000, kind: "authentication_failed" } } } })).firstFailure?.error ?? "", /authentication_failed/);
  assert.equal(analyzeLog(JSON.stringify({ session: "s", is_error: true, result: "API key is disabled" })).firstFailure?.error, "API key is disabled");
  assert.equal(analyzeLog(JSON.stringify({ id: 1, status: "failed", error: "" })).totals.errors, 1);
  assert.equal(analyzeLog(JSON.stringify({ update: "info", _meta: { agent: { error: null } } })).totals.errors, 0);
});

test("does not count zero failures, chat text in a request or a heading as failures", () => {
  for (const line of ["Passed: 3, Failed: 0", "total=14 error=0 warn=2", "12 passed, 0 failed", "No exception. Output:", "finished without errors", '{ "role": "system", "content": "Error: connection error" },', "Full traceback:"]) assert.equal(analyzeLog(`${line}\nrun finished`).totals.errors, 0, line);
  assert.equal(analyzeLog("Passed: 3, Failed: 1\nrun finished").totals.errors, 1);
  assert.equal(classifyError("500 Internal Server Error: model startup failed: out of memory")?.id, "memory");
});

test("keeps later tries apart, and gives side by side calls their own results", () => {
  const line = "ERROR fetch_order failed: connection refused by orders.internal:8080";
  assert.equal(analyzeLog(`2026-01-02 10:00:00 ${line}\n2026-01-02 10:00:05 ${line}\n2026-01-02 10:00:15 ${line}`).totals.errors, 3);
  const calls = "2026-01-02 10:00:00 INFO tool_call: get_order id=1\n2026-01-02 10:00:01 INFO tool_call: get_order id=2\n";
  const both = analyzeLog(`${calls}2026-01-02 10:00:03 INFO tool get_order returned ok\n2026-01-02 10:00:04 INFO tool get_order failed: HTTP 500`);
  assert.deepEqual(both.steps.map((s) => [s.status, s.durationMs]), [["ok", 3000], ["error", 3000]]);
});

test("still sees a failure on a line that also says there was no error", () => {
  for (const line of ["tool pay stopped without an error message, status 500", "Worker failed without error", "no exception handler for tool pay, crashed"]) assert.equal(analyzeLog(`run started\n${line}`).totals.errors, 1, line);
});

test("takes the word ERROR at its word when no line says more", () => {
  const found = analyzeLog(["order 5 rejected by bank", "card not charged", "stock is empty", "customer not notified", "job stopped"].map((l) => `ERROR ${l}`).join("\n"));
  assert.match(found.firstFailure?.error ?? "", /order 5 rejected by bank/);
});
