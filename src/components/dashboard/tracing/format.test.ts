import assert from "node:assert/strict";
import test from "node:test";
import { failedStepIds } from "../../../lib/failed-steps.ts";

import {
  hungStepId,
  imageDataUrl,
  missingImageNote,
  parseImageAttachments,
  argKeyDrift,
  parseTypedRange,
  errorRateHint,
  errorRateShare,
  runRecovered,
  comparePair,
  chatMessages,
  startingQuery,
  unchangedPrefix,
  tokenSplit,
  runTokenSplit,
  costOutlier,
  quickFilterThresholds,
  traceTotals,
  compactNumber,
  costShareLabel,
  contentNotRecorded,
  listPriced,
  unpriced, unknownCostStep,
  hiddenErrorReason,
  agentPrefixedName,
  downloadBody,
  firstProblemSpan,
  isMalformedJson,
  traceJson,
  emptyTracesState,
  finishReason,
  listPaging,
  listQuery,
  costCell,
  costNote,
  costText, runSentNoTokens, sentNoTokens,
  formatCost,
  formatDuration,
  formatErrorRate,
  formatTime,
  fullTimestamp,
  parsePayload,
  parseTime,
  previewText,
  callInput,
  relativeTime,
  stepRowLabel,
  stepKind,
  toolSchemaEstimate,
  toCsv,
  traceLinkUrl,
  editorRunUrl,
  runsToCsv,
  parseRunStatusFilter,
  runsPageTotalLabel,
  traceRowLabel,
  detectPersonalData,
} from "./format.ts";

test("formatDuration: zero, negative and invalid values collapse to 0 ms", () => {
  for (const value of [0, -5, -1_000_000, NaN, Infinity, null, undefined]) {
    assert.equal(formatDuration(value as number), "0 ms", String(value));
  }
});

test("formatDuration: picks the unit by magnitude", () => {
  assert.equal(formatDuration(0.4), "0 ms");
  assert.equal(formatDuration(999), "999 ms");
  assert.equal(formatDuration(1000), "1.00 s");
  assert.equal(formatDuration(9_990), "9.99 s");
  assert.equal(formatDuration(12_340), "12.3 s");
  assert.equal(formatDuration(60_000), "1m 0s");
  assert.equal(formatDuration(125_000), "2m 5s");
  assert.equal(formatDuration(3_600_000), "1h 0m");
  assert.equal(formatDuration(5_400_000), "1h 30m");
  assert.equal(formatDuration(86_400_000), "1d 0h");
  assert.equal(formatDuration(90_000_000), "1d 1h");
});

test("formatDuration: values that round up to the next unit use that unit", () => {
  assert.equal(formatDuration(999.6), "1.00 s");
  assert.equal(formatDuration(59_960), "1m 0s");
});

test("formatDuration: very large values stay in days", () => {
  assert.equal(formatDuration(86_400_000 * 400), "400d 0h");
});

test("costText: steps without a price are not $0, a partly priced sum says there is more, a real zero stays $0", () => {
  assert.equal(costText(0, 0), "$0");
  assert.equal(costText(0, undefined), "$0");
  assert.equal(costText(0, 1), "No price yet");
  assert.equal(costText(0.25, 2), "$0.2500+");
  assert.equal(costText(0.25, 2, (usd) => `$${usd.toFixed(2)}`), "$0.25+");
  assert.deepEqual([costCell(0, 0), costCell(0, 1), costCell(0.25, 2)], [0, "", 0.25]);
  assert.equal(costNote(0), undefined);
  assert.match(costNote(1) ?? "", /^1 step has no price/);
});

test("formatCost: zero, null and negative", () => {
  assert.equal(formatCost(0), "$0");
  assert.equal(formatCost(null), "$0");
  assert.equal(formatCost(undefined), "$0");
  assert.equal(formatCost(NaN), "$0");
  assert.match(formatCost(-0.5), /^\$-0\.5/);
});

test("formatCost: precision depends on magnitude", () => {
  assert.equal(formatCost(0.000123), "$0.00012");
  assert.equal(formatCost(0.05), "$0.0500");
  assert.equal(formatCost(0.9999), "$0.9999");
  assert.equal(formatCost(1), "$1.00");
  assert.equal(formatCost(12.5), "$12.50");
  assert.equal(formatCost(1_000_000), "$1000000.00");
});

test("formatCost: a nonzero cost below the display precision is not shown as zero", () => {
  assert.equal(formatCost(0.000004), "<$0.00001");
  assert.equal(formatCost(0.00004), "$0.00004");
  assert.equal(formatCost(0.000005), "$0.00001");
});

test("compactNumber: small, zero, negative and large values", () => {
  assert.equal(compactNumber(0), "0");
  assert.equal(compactNumber(null), "0");
  assert.equal(compactNumber(undefined), "0");
  assert.equal(compactNumber(999), "999");
  assert.equal(compactNumber(1500), "1.5K");
  assert.equal(compactNumber(-1500), "-1.5K");
  assert.equal(compactNumber(2_500_000), "2.5M");
  assert.equal(compactNumber(3_000_000_000), "3B");
  assert.equal(compactNumber(7e12), "7T");
  assert.equal(compactNumber(1e15), "1000T");
});

test("listPaging: keeps known page sizes and a non-negative page, and falls back otherwise", () => {
  assert.deepEqual(listPaging({ page: "2", pageSize: "100" }), { page: 2, pageSize: 100 });
  assert.deepEqual(listPaging({}), { page: 0, pageSize: 50 });
  assert.deepEqual(listPaging({ page: "-3", pageSize: "abc" }), { page: 0, pageSize: 50 });
  assert.deepEqual(listPaging({ page: "1.5", pageSize: "30" }), { page: 0, pageSize: 50 });
});

test("listQuery: opening, closing or stepping through a trace keeps the list request the same", () => {
  const base = { range: "24h", status: "error", mode: "chart" };
  const key = JSON.stringify(listQuery(base));
  const panels: Record<string, string>[] = [{ trace: "run-1" }, { trace: "run-2", view: "timeline", step: "s1" }, { ask: "why", savedView: "v1", columns: "[]" }];
  for (const panel of panels) {
    assert.equal(JSON.stringify(listQuery({ ...base, ...panel })), key);
  }
  assert.notEqual(JSON.stringify(listQuery({ ...base, status: "ok" })), key);
  assert.notEqual(JSON.stringify(listQuery({ ...base, page: "1" })), key);
  assert.equal(JSON.stringify(listQuery({ status: "error", range: "24h", mode: "chart" })), key);
});

test("parseTime: treats space-separated timestamps as UTC", () => {
  assert.equal(parseTime("2024-01-02 03:04:05"), Date.UTC(2024, 0, 2, 3, 4, 5));
  assert.equal(parseTime("2024-01-02T03:04:05Z"), Date.UTC(2024, 0, 2, 3, 4, 5));
  assert.ok(Number.isNaN(parseTime("not a date")));
});

test("parseTime: reads ISO offsets and fractional database timestamps as UTC", () => {
  assert.equal(parseTime("2024-01-02T05:04:05+02:00"), Date.UTC(2024, 0, 2, 3, 4, 5));
  assert.equal(parseTime("2024-01-02 03:04:05.250"), Date.UTC(2024, 0, 2, 3, 4, 5, 250));
  assert.ok(Number.isNaN(parseTime("")));
});

test("formatTime: shows database UTC times in the viewer's zone and returns invalid input unchanged", () => {
  const zone = process.env.TZ;
  try {
    process.env.TZ = "UTC";
    assert.match(formatTime("2024-01-02 03:04:05"), /03:04:05/);
    process.env.TZ = "Asia/Tokyo";
    assert.match(formatTime("2024-01-02 03:04:05"), /12:04:05/);
  } finally {
    if (zone === undefined) delete process.env.TZ;
    else process.env.TZ = zone;
  }
  assert.equal(formatTime("not a date"), "not a date");
  assert.equal(formatTime(""), "");
});

test("relativeTime: buckets by elapsed time", () => {
  const now = Date.UTC(2024, 0, 2, 12, 0, 0);
  assert.equal(relativeTime("2024-01-02 12:00:00", now), "just now");
  assert.equal(relativeTime("2024-01-02 12:00:30", now), "just now", "future clamps to zero");
  assert.equal(relativeTime("2024-01-02 11:59:18", now), "42s ago");
  assert.equal(relativeTime("2024-01-02 11:55:00", now), "5m ago");
  assert.equal(relativeTime("2024-01-02 09:00:00", now), "3h ago");
  assert.doesNotMatch(relativeTime("2023-12-01 09:00:00", now), /ago|just now/);
  assert.equal(relativeTime("garbage", now), "garbage");
});

test("fullTimestamp: ISO in UTC plus the viewer's local time, for pasting into incident notes", () => {
  const zone = process.env.TZ;
  try {
    process.env.TZ = "Asia/Tokyo";
    const out = fullTimestamp("2026-12-04 10:00:00");
    assert.ok(out.startsWith("2026-12-04T10:00:00Z ("), out);
    assert.match(out, /Dec 4, 2026.*7:00:00/);
    assert.equal(fullTimestamp(Date.UTC(2026, 11, 4, 10)), out);
    assert.equal(fullTimestamp("garbage"), "garbage");
  } finally {
    if (zone === undefined) delete process.env.TZ;
    else process.env.TZ = zone;
  }
});

test("stepRowLabel: names the step, its type, its status and when it ran for screen readers", () => {
  const at = "2026-11-20T10:15:00Z";
  assert.equal(stepRowLabel({ name: "search_docs", type: "tool", errors: 0, createdAt: at }), `search_docs, tool, succeeded, ${formatTime(at)}`);
  assert.equal(stepRowLabel({ name: "gpt-5 call", type: "llm", errors: 3, createdAt: at }), `gpt-5 call, llm, failed, ${formatTime(at)}`);
});

test("toCsv: quotes cells, escapes quotes and neutralises formulas", () => {
  assert.equal(toCsv(["a", "b"], [[1, "x,y"]]), '"a","b"\r\n"1","x,y"');
  assert.equal(toCsv(["h"], [['say "hi"']]), '"h"\r\n"say ""hi"""');
  assert.equal(toCsv(["h"], [["=SUM(A1)"], ["+cmd"], ["-1+2"], ["@x"]]), '"h"\r\n"\'=SUM(A1)"\r\n"\'+cmd"\r\n"\'-1+2"\r\n"\'@x"');
  assert.equal(toCsv(["h"], [[-0.5], ["-3"], ["-1.5e-3"]]), '"h"\r\n"-0.5"\r\n"-3"\r\n"-1.5e-3"');
  assert.equal(toCsv(["h"], []), '"h"');
});

test("parsePayload: JSON, double-encoded JSON, plain text and empty", () => {
  assert.deepEqual(parsePayload('{"a":1}'), { a: 1 });
  assert.deepEqual(parsePayload(JSON.stringify('{"a":1}')), { a: 1 });
  assert.equal(parsePayload("plain text"), "plain text");
  assert.equal(parsePayload(""), "");
  assert.equal(parsePayload(null), "");
  assert.equal(parsePayload(undefined), "");
});

test("parsePayload: whitespace-only input counts as empty", () => {
  assert.equal(parsePayload("  \n\t"), "");
});

test("chatMessages: recognises message arrays and rejects other shapes", () => {
  assert.deepEqual(chatMessages([{ role: "user", content: "hi" }]), [{ role: "user", content: "hi" }]);
  assert.deepEqual(chatMessages({ messages: [{ role: "assistant", content: [{ text: "a" }, { text: "b" }] }] }), [{ role: "assistant", content: "a\nb" }]);
  assert.deepEqual(chatMessages([{ role: "user" }]), [{ role: "user", content: "" }]);
  assert.equal(chatMessages([]), null);
  // The Vercel AI SDK keeps the messages under "prompt", after the tools.
  assert.deepEqual(chatMessages({ tools: [{ type: "function", name: "lookupOrder" }], prompt: [
    { role: "user", content: [{ type: "text", text: "Where is A1?" }] },
    { role: "assistant", content: [{ type: "tool-call", toolCallId: "c1", toolName: "lookupOrder", input: { id: "A1" } }] },
    { role: "tool", content: [{ type: "tool-result", toolCallId: "c1", toolName: "lookupOrder", output: { type: "text", value: "shipped" } }] },
  ] }), [
    { role: "user", content: "Where is A1?" }, { role: "assistant", content: 'tool_call lookupOrder({"id":"A1"})' }, { role: "tool", content: "tool_result lookupOrder: shipped" },
  ]);
  assert.equal(chatMessages({ prompt: "text" }), null);
  assert.equal(chatMessages([{ content: "no role" }]), null);
  assert.equal(chatMessages("text"), null);
  assert.equal(chatMessages(null), null);
});

test("chatMessages: a message that keeps its words outside content still shows them", () => {
  assert.deepEqual(chatMessages([{ role: "user", text: "Refund order 1003, please." }, { role: "tool", tool: "look_up_order", result: { amount: 120 } }]), [
    { role: "user", content: "Refund order 1003, please." },
    { role: "tool", content: JSON.stringify({ tool: "look_up_order", result: { amount: 120 } }, null, 2) },
  ]);
  assert.deepEqual(chatMessages([{ role: "assistant", id: "msg_1", content: null, refusal: null, tool_calls: [] }]), [{ role: "assistant", content: "" }]);
});

test("chatMessages: an OpenAI reply shows the assistant text, not the choices array", () => {
  const choices = [{ index: 0, message: { role: "assistant", content: "Paris is the capital of France.", refusal: null }, logprobs: null, finish_reason: "stop" }];
  assert.deepEqual(chatMessages(choices), [{ role: "assistant", content: "Paris is the capital of France." }]);
  const response = { id: "chatcmpl-9", object: "chat.completion", model: "gpt-4o-mini", choices, usage: { prompt_tokens: 12, completion_tokens: 7, total_tokens: 19 } };
  assert.deepEqual(chatMessages(response), [{ role: "assistant", content: "Paris is the capital of France." }]);
  const toolReply = [{ index: 0, message: { role: "assistant", content: null, tool_calls: [{ id: "call_1", type: "function", function: { name: "lookup", arguments: "{\"q\":1}" } }] }, finish_reason: "tool_calls" }];
  assert.deepEqual(chatMessages(toolReply), [{ role: "assistant", content: 'tool_call lookup({"q":1})' }]);
});

test("chatMessages: an Anthropic reply shows its text blocks as one assistant message", () => {
  const blocks = [{ type: "text", text: "Checking." }, { type: "tool_use", id: "toolu_1", name: "lookup", input: { q: 1 } }];
  assert.deepEqual(chatMessages(blocks, { reply: true }), [{ role: "assistant", content: 'Checking.\ntool_use lookup({"q":1})' }]);
  assert.deepEqual(chatMessages({ id: "msg_1", type: "message", role: "assistant", content: [{ type: "text", text: "Hello" }] }), [{ role: "assistant", content: "Hello" }]);
});

test("chatMessages: a bare list of content blocks is a reply only for model calls", () => {
  const blocks = [{ type: "text", text: "42 rows" }];
  assert.equal(chatMessages(blocks), null);
  assert.equal(chatMessages(blocks, { reply: false }), null);
  assert.deepEqual(chatMessages(blocks, { reply: true }), [{ role: "assistant", content: "42 rows" }]);
  assert.equal(chatMessages([{ type: "thinking", thinking: "hmm" }], { reply: true }), null);
});

test("chatMessages: other arrays of objects are still not messages", () => {
  assert.equal(chatMessages([{ index: 0, finish_reason: "stop" }]), null);
  assert.equal(chatMessages({ choices: [] }), null);
});

test("chatMessages: image parts show an [image] marker instead of an empty message or base64 data", () => {
  const data = "A".repeat(5000);
  const messages = chatMessages([
    { role: "user", content: [{ type: "text", text: "what is this?" }, { type: "image_url", image_url: { url: `data:image/png;base64,${data}` } }] },
    { role: "user", content: [{ type: "image", source: { type: "base64", media_type: "image/png", data } }] },
  ]);
  assert.deepEqual(messages, [{ role: "user", content: "what is this?\n[image]" }, { role: "user", content: "[image]" }]);
});

test("chatMessages: image references and web addresses come back as images, not text", () => {
  const messages = chatMessages([
    { role: "user", content: [{ type: "text", text: "compare" }, { type: "image", source: { type: "base64", media_type: "image/png", data: "uncoil-image:0" } }, { type: "image_url", image_url: { url: "https://example.com/a.png" } }, { inlineData: { mimeType: "image/png", data: "uncoil-image:1" } }] },
  ]);
  assert.deepEqual(messages, [{ role: "user", content: "compare", images: [{ ref: 0 }, { url: "https://example.com/a.png" }, { ref: 1 }] }]);
});

test("imageDataUrl: only png, jpeg, gif and webp base64 become pictures; the rest gets a reason", () => {
  assert.equal(imageDataUrl({ kind: "image", mediaType: "image/png", data: "iVBORw0KGgo=" }), "data:image/png;base64,iVBORw0KGgo=");
  assert.equal(imageDataUrl({ kind: "image", mediaType: "image/svg+xml", data: "PHN2Zz4=" }), null);
  assert.equal(imageDataUrl({ kind: "image", mediaType: "image/png", data: "\" onerror=\"x" }), null);
  assert.equal(imageDataUrl({ kind: "image", omitted: "too_large", bytes: 300000 }), null);
  assert.match(missingImageNote({ kind: "image", omitted: "too_large", bytes: 300000 }), /over the size limit.*293 KB/);
  assert.deepEqual(parseImageAttachments("not json"), []);
  assert.equal(parseImageAttachments('[{"kind":"image","bytes":5},{"name":"trace.zip"}]').length, 2);
});

test("callInput takes a lone argument out of its brackets and leaves real lists alone", () => {
  assert.equal(callInput(["Refund order 1003"]), "Refund order 1003");
  assert.equal(callInput([1003]), 1003);
  assert.deepEqual(callInput(["1003", 20]), ["1003", 20]);
  assert.deepEqual(callInput([{ role: "user", content: "hi" }]), [{ role: "user", content: "hi" }]);
  assert.deepEqual(callInput({ args: [], kwargs: { message: "hi" } }), { message: "hi" });
  assert.deepEqual(callInput({ args: ["1003"], kwargs: { reason: "late" } }), { args: ["1003"], kwargs: { reason: "late" } });
  assert.equal(previewText('["Refund order 1003"]'), "Refund order 1003");
});

test("previewText: last chat message, collapsed whitespace, 160 char cap", () => {
  assert.equal(previewText(null), "");
  assert.equal(previewText(""), "");
  assert.equal(previewText(JSON.stringify([{ role: "user", content: "first" }, { role: "assistant", content: "  last \n\n one " }])), "last one");
  assert.equal(previewText("just   text"), "just text");
  assert.equal(previewText('{"k":1}'), '{"k":1}');
  assert.equal(previewText("x".repeat(500)).length, 160);
});

test("stepKind: maps aliases, lowercases and tolerates empty input", () => {
  assert.equal(stepKind("llm_call"), "llm");
  assert.equal(stepKind("TOOL_CALL"), "tool");
  assert.equal(stepKind("Chain"), "agent");
  assert.equal(stepKind("retriever"), "retriever");
  assert.equal(stepKind(""), "");
  assert.equal(stepKind(undefined as unknown as string), "");
});

test("traceRowLabel: names the trace, its status and its start time for screen readers", () => {
  const started = "2026-11-20T10:15:00Z";
  assert.match(traceRowLabel({ traceName: "refund", runId: "r", errorCount: 0, startedAt: started }, "policy"), /completed, failed check policy/);
  assert.equal(traceRowLabel({ traceName: "checkout agent", runId: "run_1", errorCount: 0, startedAt: started }), `checkout agent, succeeded, ${formatTime(started)}`);
  assert.equal(traceRowLabel({ traceName: "", runId: "run_abcdefghijklmnop", errorCount: 2, startedAt: started }), `run_abcdefgh, failed, ${formatTime(started)}`);
});

test("emptyTracesState: setup guide only for the full 90 days, otherwise name the empty range", () => {
  assert.deepEqual(emptyTracesState({ filtered: false, range: "90d", rangeLabel: "Last 90 days", custom: false }), { kind: "setup" });
  assert.deepEqual(emptyTracesState({ filtered: false, range: "1h", rangeLabel: "Last hour", custom: false }), { kind: "range", title: "No traces in the last hour" });
  assert.deepEqual(emptyTracesState({ filtered: false, range: "7d", rangeLabel: "Last 7 days", custom: false }), { kind: "range", title: "No traces in the last 7 days" });
  assert.deepEqual(emptyTracesState({ filtered: false, range: "90d", rangeLabel: "Last 90 days", custom: true }), { kind: "range", title: "No traces in this time window" });
  assert.deepEqual(emptyTracesState({ filtered: true, range: "1h", rangeLabel: "Last hour", custom: false }), { kind: "filtered" });
});

test("hiddenErrorReason: a failed step with no message still says why", () => {
  assert.deepEqual(hiddenErrorReason({ errorType: "RateLimitError", metadata: '{"contentRecorded":false,"errorCode":"429"}' }), { label: "RateLimitError 429", note: "Message hidden: content capture is off" });
  assert.deepEqual(hiddenErrorReason({ errorType: "", metadata: { errorCode: "ECONNRESET" } }), { label: "Error ECONNRESET", note: "" });
  assert.deepEqual(hiddenErrorReason({ errorType: "TypeError", metadata: '{"contentRecorded":false}' }), { label: "TypeError", note: "Message hidden: content capture is off" });
  assert.deepEqual(hiddenErrorReason({ errorType: "TypeError", metadata: '{"errorCode":"<script>"}' }), { label: "TypeError", note: "" });
  assert.deepEqual(hiddenErrorReason({ errorType: "RateLimitError", metadata: '{"errorCode":429}' }), { label: "RateLimitError 429", note: "" });
  assert.deepEqual(hiddenErrorReason({ errorType: "RateLimitError", metadata: { errorCode: 42.9 } }), { label: "RateLimitError", note: "" });
  assert.deepEqual(hiddenErrorReason({ errorType: "RateLimitError", metadata: { errorCode: 700 } }), { label: "RateLimitError", note: "" });
  assert.equal(hiddenErrorReason({ errorType: "TypeError", errorMessage: "boom", metadata: '{"contentRecorded":false,"errorCode":"500"}' }), null);
});

test("listPriced: only steps ingest priced from public list prices", () => {
  assert.equal(listPriced('{"costSource":"list","team":"a"}'), true);
  assert.equal(listPriced({ costSource: "list" }), true);
  assert.equal(listPriced('{"costSource":"provider"}'), false);
  assert.equal(listPriced("not json"), false);
  assert.equal(listPriced(undefined), false);
});

test("unpriced: only steps ingest marked as having no known price", () => {
  assert.equal(unpriced('{"costSource":"none","team":"a"}'), true);
  assert.equal(unpriced({ costSource: "none" }), true);
  assert.equal(unpriced({ costSource: "list" }), false);
  assert.equal(unpriced("not json"), false);
  assert.equal(unpriced(undefined), false);
  const metadata = { costSource: "none" };
  assert.equal(unknownCostStep({ spanType: "llm_call", inputTokens: 10, costUsd: 0, metadata }), true);
  assert.equal(unknownCostStep({ spanType: "tool_call", costUsd: 0, metadata }), true);
  assert.equal(unknownCostStep({ spanType: "span", inputTokens: 10, costUsd: 0, metadata }), false, "a wrapper's token totals repeat its child calls");
  assert.equal(unknownCostStep({ spanType: "llm_call", modelId: "x", costUsd: 0.5, metadata }), false);
});

test("contentNotRecorded: only spans the SDK marked with contentRecorded false", () => {
  assert.equal(contentNotRecorded('{"contentRecorded":false,"team":"a"}'), true);
  assert.equal(contentNotRecorded({ contentRecorded: false }), true);
  assert.equal(contentNotRecorded('{"contentRecorded":true}'), false);
  assert.equal(contentNotRecorded('{"contentRecorded":"false"}'), false);
  assert.equal(contentNotRecorded("{}"), false);
  assert.equal(contentNotRecorded("not json"), false);
  assert.equal(contentNotRecorded(undefined), false);
});

test("chatMessages: shows OpenAI tool calls and Anthropic tool_use / tool_result blocks", () => {
  const openai = chatMessages([{ role: "assistant", content: null, tool_calls: [{ id: "c1", type: "function", function: { name: "search", arguments: "{\"q\":\"x\"}" } }] }]);
  assert.deepEqual(openai, [{ role: "assistant", content: "tool_call search({\"q\":\"x\"})" }]);
  const anthropic = chatMessages([
    { role: "assistant", content: [{ type: "text", text: "Looking" }, { type: "tool_use", id: "t1", name: "search", input: { q: "x" } }] },
    { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: [{ type: "text", text: "found" }] }] },
  ]);
  assert.deepEqual(anthropic, [
    { role: "assistant", content: "Looking\ntool_use search({\"q\":\"x\"})" },
    { role: "user", content: "tool_result: found" },
  ]);
});

test("chatMessages: reads Gemini contents with text, functionCall and functionResponse parts", () => {
  const gemini = chatMessages({ contents: [
    { role: "user", parts: [{ text: "Weather?" }] },
    { role: "model", parts: [{ functionCall: { name: "get_weather", args: { city: "Oslo" } } }, { functionCall: { name: "get_time", args: { tz: "CET" } } }] },
    { parts: [{ functionResponse: { name: "get_weather", response: { temp: 3 } } }] },
  ] });
  assert.deepEqual(gemini, [
    { role: "user", content: "Weather?" },
    { role: "model", content: "tool_call get_weather({\"city\":\"Oslo\"})\ntool_call get_time({\"tz\":\"CET\"})" },
    { role: "user", content: "tool_result get_weather: {\"temp\":3}" },
  ]);
});

test("runsToCsv neutralises formula-like run values", () => {
  const csv = runsToCsv([
    { runId: '=HYPERLINK("x")', status: "error", primaryModel: "@gpt", sessionId: null, spanCount: 2, totalCostUsd: 0.5, startedAt: "2026-01-01" },
  ]);
  const [header, row] = csv.split("\r\n");
  assert.equal(header, '"run_id","status","model","session_id","spans","cost_usd","started_at"');
  assert.ok(row.startsWith(`"'=HYPERLINK(""x"")"`));
  assert.ok(row.includes(`"'@gpt"`));
});

test("downloadBody: CSV gets one UTF-8 BOM, other types are untouched", () => {
  assert.equal(downloadBody('"h"\r\n"日本語"', "text/csv;charset=utf-8"), '\uFEFF"h"\r\n"日本語"');
  assert.equal(downloadBody("\uFEFFx", "text/csv"), "\uFEFFx");
  assert.equal(downloadBody("{}", "application/json"), "{}");
});

test("parseRunStatusFilter accepts run statuses and falls back to all for anything else", () => {
  assert.equal(parseRunStatusFilter("failed"), "failed");
  assert.equal(parseRunStatusFilter("running"), "running");
  assert.equal(parseRunStatusFilter("bogus"), "all");
  assert.equal(parseRunStatusFilter(null), "all");
});

test("detectPersonalData flags emails and Luhn-valid card numbers only", () => {
  assert.deepEqual(detectPersonalData('{"to":"jo@example.com"}'), ["email"]);
  assert.deepEqual(detectPersonalData("card 4242 4242 4242 4242"), ["card number"]);
  assert.deepEqual(detectPersonalData("order 1234 5678 9012 3456, run 20240101123456"), []);
  assert.deepEqual(detectPersonalData("[REDACTED_EMAIL] and [REDACTED_CARD]"), []);
  assert.deepEqual(detectPersonalData(""), []);
  assert.deepEqual(detectPersonalData(undefined), []);
});

test("detectPersonalData stays fast on long payloads with no spaces", () => {
  const long = "A".repeat(200_000);
  const started = performance.now();
  assert.deepEqual(detectPersonalData(long), []);
  assert.deepEqual(detectPersonalData(`${long}@`), []);
  assert.deepEqual(detectPersonalData(`${long} jo@example.com`), ["email"]);
  assert.ok(performance.now() - started < 100, "three 200 KB scans should take well under 100 ms");
});

test("toolSchemaEstimate: counts tools in a step input and estimates tokens at four characters each", () => {
  const tools = [{ name: "search", description: "x".repeat(60) }, { name: "fetch", description: "y".repeat(60) }];
  const estimate = toolSchemaEstimate(JSON.stringify({ messages: [], tools }));
  assert.equal(estimate?.count, 2);
  assert.equal(estimate?.tokens, Math.ceil(JSON.stringify(tools).length / 4));
  assert.equal(toolSchemaEstimate(JSON.stringify({ messages: [] })), null);
  assert.equal(toolSchemaEstimate(JSON.stringify({ tools: [] })), null);
  assert.equal(toolSchemaEstimate("plain text"), null);
  assert.equal(toolSchemaEstimate(undefined), null);
});

test("argKeyDrift flags a tool call whose argument keys differ from that tool's earlier calls", () => {
  const call = (spanId: string, toolName: string, args: unknown) => ({ spanId, toolName, input: JSON.stringify(args) });
  const drift = argKeyDrift([
    call("a1", "search", { query: "x", limit: 5 }),
    call("b1", "fetch", { url: "u" }),
    call("a2", "search", { query: "y", limit: 5 }),
    call("a3", "search", { q: "z", limit: 5 }),
    call("b2", "fetch", { url: "v", retries: 2 }),
    call("a4", "search", { query: "w", limit: 5 }),
  ]);
  assert.deepEqual(drift.get("a3"), { added: ["q"], missing: ["query"] });
  assert.deepEqual(drift.get("b2"), { added: ["retries"], missing: [] });
  // Too little history, or the same keys as before, is not drift.
  assert.equal(drift.has("a1"), false);
  assert.equal(drift.has("b1"), false);
  assert.equal(drift.has("a2"), false);
  assert.equal(drift.has("a4"), false);
  assert.equal(argKeyDrift([call("x", "t", "not json object")]).size, 0);
});

test("unchangedPrefix: counts repeated leading messages and keeps one visible", () => {
  const m = (...contents: string[]) => contents.map((content, i) => ({ role: i % 2 ? "assistant" : "user", content }));
  assert.equal(unchangedPrefix(m("a", "b", "c"), m("a", "b", "c", "d", "e")), 3);
  assert.equal(unchangedPrefix(m("a", "b", "c"), m("a", "b", "c")), 2);
  assert.equal(unchangedPrefix(m("a", "b", "c"), m("a", "x", "c", "d")), 0);
  assert.equal(unchangedPrefix(m("a"), m("a", "b")), 0);
  assert.equal(unchangedPrefix(null, m("a", "b", "c")), 0);
});

test("firstProblemSpan: finds the earliest step with an error or an error-shaped result", () => {
  const span = (spanId: string, createdAt: string, extra: Record<string, unknown> = {}) => ({ spanId, spanType: "tool", createdAt, ...extra });
  assert.equal(firstProblemSpan([span("a", "2026-01-01 10:00:00", { output: '{"ok":true}' })]), null);
  const spans = [
    span("late-error", "2026-01-01 10:00:05", { errorType: "Timeout" }),
    span("ok", "2026-01-01 10:00:00", { output: "done" }),
    span("empty", "2026-01-01 10:00:02", { output: "  " }),
  ];
  assert.deepEqual(firstProblemSpan(spans), { spanId: "empty", reason: "empty-output" });
  assert.deepEqual(firstProblemSpan([span("bad", "2026-01-01 10:00:00", { output: '{"a":' })]), { spanId: "bad", reason: "invalid-json" });
  assert.deepEqual(firstProblemSpan([span("e", "2026-01-01 10:00:00", { spanType: "error" })]), { spanId: "e", reason: "error" });
  // Plain text is fine, LLM steps may be empty, and withheld content is not a problem.
  assert.equal(firstProblemSpan([span("t", "2026-01-01 10:00:00", { output: "plain text" })]), null);
  assert.equal(firstProblemSpan([span("l", "2026-01-01 10:00:00", { spanType: "llm", output: "" })]), null);
  assert.equal(firstProblemSpan([span("w", "2026-01-01 10:00:00", { output: "", metadata: '{"contentRecorded":false}' })]), null);
  // A hand-over between agents and a tool that the browser runs never have a result of their own.
  for (const toolName of ["handoff: Triage -> Refunds", "client_tool: openMap"]) assert.equal(firstProblemSpan([span("h", "2026-01-01 10:00:00", { toolName, output: "" })]), null);
  for (const output of ['[{"a":1}, {"b', '{"items":[{"id":1},{"id":2}', "[1, 2, 3", '{"to":"[redacted]","body":"tru'])
    assert.deepEqual(firstProblemSpan([span("cut", "2026-01-01 10:00:00", { output })]), { spanId: "cut", reason: "invalid-json" }, output);
  // A tool that hands its error back as a normal result, but not a result that is about errors.
  for (const output of ['{"error":"order not found","id":7}', '{"status":"error","message":"card declined"}', "Error: permission denied", "<html><head><title>502 Bad Gateway</title></head></html>",
    "Error executing tool get_stock: HTTP Error 500", "Error reading notes.txt: no such file", '{"success":false,"observation":"division by zero"}', '{"raw_content":null,"failure_reason":"HTTP_500"}'])
    assert.deepEqual(firstProblemSpan([span("x", "2026-01-01 10:00:00", { output })]), { spanId: "x", reason: "error-result" }, output);
  for (const output of ['{"error":null,"balance":120}', '{"error":"none"}', '{"error":"No error"}', '{"error":false}', '[{"level":"error","message":"Error: refused"}]', '{"status":"ok","last_error":"timeout"}', '{"job":9,"status":"failed"}', "Errors found: 0", "Error handling in Python: a short guide", '{"success":true,"failure_reason":"none"}', "Error loading states in React: best practices", '{"success":null}',
    "[e1] quote NVDA price 144.62", "[1] Paris is the capital", "[1, 2] and [3] are cited", "[10.1.0.4, 10.1.0.5]", "{'city': 'Oslo'}", "[{'city': 'Oslo'}]", '{"a":1}\n{"b":2}', '{"seconds": 0.[redacted]}', "<html><head><title>502 ways to cook</title></head></html>", `<<title>400 ${"A".repeat(40)}`])
    assert.equal(firstProblemSpan([span("y", "2026-01-01 10:00:00", { output })]), null, output);
});

test("agentPrefixedName: prefixes non-agent steps with the agent that ran them", () => {
  assert.equal(agentPrefixedName("search", "tool", '{"gen_ai.agent.name":"researcher"}'), "researcher / search");
  assert.equal(agentPrefixedName("gpt-4o", "llm", { langgraph_node: "planner" }), "planner / gpt-4o");
  assert.equal(agentPrefixedName("gpt-4o", "llm", '{"agent":{"name":"writer"}}'), "writer / gpt-4o");
  // Fallbacks: no metadata, bad JSON, blank names, agent steps and already-prefixed names stay as they are.
  assert.equal(agentPrefixedName("search", "tool", ""), "search");
  assert.equal(agentPrefixedName("search", "tool", "not json"), "search");
  assert.equal(agentPrefixedName("search", "tool", '{"agent_name":"  "}'), "search");
  assert.equal(agentPrefixedName("researcher", "agent", '{"agent_name":"researcher"}'), "researcher");
  assert.equal(agentPrefixedName("researcher / search", "tool", '{"agent_name":"researcher"}'), "researcher / search");
});

test("costOutlier: needs 10 priced peers, flags at 3x the median, never flags cheaper runs", () => {
  const peers = [...Array(9).fill(1), 4];
  assert.equal(costOutlier(4, peers), 4);
  assert.equal(costOutlier(3, peers), 3);
  assert.equal(costOutlier(2.9, peers), null);
  assert.equal(costOutlier(0.1, peers), null);
  assert.equal(costOutlier(4, peers.slice(1)), null);
  assert.equal(costOutlier(0, peers), null);
});

test("finishReason reads the SDK key and the OTLP array-as-JSON-string form", () => {
  assert.deepEqual(finishReason('{"finishReason":"stop"}'), { reason: "stop", cutOff: false });
  assert.deepEqual(finishReason({ finishReason: "max_tokens" }), { reason: "max_tokens", cutOff: true });
  assert.deepEqual(finishReason('{"gen_ai.response.finish_reasons":"[{\\"stringValue\\":\\"length\\"}]"}'), { reason: "length", cutOff: true });
  assert.deepEqual(finishReason('{"gen_ai.response.finish_reasons":["tool_calls"]}'), { reason: "tool_calls", cutOff: false });
  assert.equal(finishReason('{"finishReason":""}'), null);
  assert.equal(finishReason("not json"), null);
  assert.equal(finishReason(null), null);
});

test("costShareLabel shows a step's share of run cost and stays empty without costs", () => {
  assert.equal(costShareLabel(0.62, 1), "62%");
  assert.equal(costShareLabel(0.001, 1), "<1%");
  assert.equal(costShareLabel(2, 1), "100%");
  assert.equal(costShareLabel(0, 1), "");
  assert.equal(costShareLabel(0.5, 0), "");
});

test("isMalformedJson flags truncated JSON arguments only", () => {
  assert.equal(isMalformedJson('{"city": "Par'), true);
  assert.equal(isMalformedJson('[1, 2,'), true);
  assert.equal(isMalformedJson('{"city": "Paris"}'), false);
  assert.equal(isMalformedJson("plain text"), false);
  assert.equal(isMalformedJson(""), false);
  assert.equal(isMalformedJson(undefined), false);
});

test("error rate is a share of calls and never exceeds 100%", () => {
  assert.equal(formatErrorRate(0, 0), "—");
  assert.equal(formatErrorRate(0, 40), "0%");
  assert.equal(formatErrorRate(1, 4000), "<0.1%");
  assert.equal(formatErrorRate(3, 40), "7.5%");
  assert.equal(formatErrorRate(13, 40), "33%");
  assert.equal(formatErrorRate(9, 4), "100%");
});

test("traceLinkUrl keeps the page address and filters, sets the run and step, and escapes them", () => {
  const link = traceLinkUrl("https://app.example/dashboard/p1/tracing?range=7d&step=old", "run/1 a&b", "s#1");
  const url = new URL(link);
  assert.equal(url.pathname, "/dashboard/p1/tracing");
  assert.equal(url.searchParams.get("range"), "7d");
  assert.equal(url.searchParams.get("trace"), "run/1 a&b");
  assert.equal(url.searchParams.get("step"), "s#1");
  assert.equal(url.hash, "");
  assert.equal(new URL(traceLinkUrl(link, "r2")).searchParams.has("step"), false);
});

test("editorRunUrl keeps only the tracing path, trace and step", () => {
  const link = editorRunUrl("https://user:pw@app.example:8443/dashboard/p1/tracing?search=api_key%3Dsk-live-123&range=7d&step=old&trace=other#token=abc", "run/1 a&b", "s#1");
  assert.equal(link, "https://app.example:8443/dashboard/p1/tracing?trace=run%2F1+a%26b&step=s%231");
  assert.equal(new URL(editorRunUrl("https://app.example/dashboard/p1/tracing?x=1", "r2")).search, "?trace=r2");
});

test("traceJson: run summary plus spans ordered by start time with payloads parsed", () => {
  const spans = [
    { spanId: "b", createdAt: "2026-01-01T00:00:02.000Z", input: '{"q":1}', output: "plain", metadata: "" },
    { spanId: "a", createdAt: "2026-01-01T00:00:01.000Z", input: undefined, output: '"{\\"ok\\":true}"', metadata: undefined },
  ];
  const parsed = JSON.parse(traceJson("run_1", undefined, spans));
  assert.equal(parsed.runId, "run_1");
  assert.equal(parsed.summary, null);
  assert.deepEqual(parsed.spans.map((span: { spanId: string }) => span.spanId), ["a", "b"]);
  assert.deepEqual(parsed.spans[0].output, { ok: true });
  assert.deepEqual(parsed.spans[1].input, { q: 1 });
  assert.equal(spans[0].spanId, "b");
});

test("traceJson leaves the list's shortened previews out of the summary", () => {
  const { summary } = JSON.parse(traceJson("run_1", { runId: "run_1", errorCount: 1, inputPreview: "in", outputPreview: "password=x" }, []));
  assert.deepEqual(summary, { runId: "run_1", errorCount: 1 });
});

test("runsPageTotalLabel shows a page total only when no filter beyond status narrows the list", () => {
  const counts = {
    all: 1000, running: 0, completed: 995, failed: 5, cancelled: 0,
    cappedByStatus: { all: false, running: false, completed: false, failed: false, cancelled: false },
  };
  assert.equal(runsPageTotalLabel({ counts, status: "all", pageSize: 25, filters: {} }), " of 40");
  assert.equal(runsPageTotalLabel({ counts, status: "failed", pageSize: 25, filters: { days: "30" } }), " of 1");
  assert.equal(runsPageTotalLabel({ counts, status: "all", pageSize: 25, filters: { days: "7" } }), "");
  assert.equal(runsPageTotalLabel({ counts, status: "all", pageSize: 25, filters: { model: "gpt-4o" } }), "");
  assert.equal(runsPageTotalLabel({ counts, status: "all", pageSize: 25, filters: { q: "run_1", minCost: " " } }), "");
  assert.equal(runsPageTotalLabel({ counts: null, status: "all", pageSize: 25, filters: {} }), "");
});

test("runsPageTotalLabel marks a capped total only for the status being shown", () => {
  const counts = {
    all: 5000, running: 0, completed: 5000, failed: 12, cancelled: 0,
    cappedByStatus: { all: true, running: false, completed: true, failed: false, cancelled: false },
  };
  assert.equal(runsPageTotalLabel({ counts, status: "all", pageSize: 50, filters: {} }), " of 100+");
  assert.equal(runsPageTotalLabel({ counts, status: "failed", pageSize: 10, filters: {} }), " of 2");
});

test("quickFilterThresholds uses p95 latency and a multiple of the median cost", () => {
  assert.deepEqual(quickFilterThresholds(2400.4, [0, 0.01, 0.03, 0.02]), { slow: "2400", costly: String(0.02 * 3) });
  assert.deepEqual(quickFilterThresholds(0, [0, 0]), { slow: null, costly: null });
});

test("a run saved by a retry reads as recovered, and the error rate hint keeps it apart from failures", () => {
  assert.equal(runRecovered({ recovered: 1 }), true);
  assert.equal(runRecovered({ recovered: "1" }), true);
  assert.equal(runRecovered({ recovered: 0 }), false);
  assert.equal(runRecovered({}), false);
  assert.equal(errorRateHint({ errors: 3, recovered: 2 }), "3 failed · 2 partly");
  assert.equal(errorRateHint({ errors: 0 }), "0 failed");
  assert.equal(errorRateHint({ errors: 0, recovered: 1 }), "1 partly failed");
  assert.equal(errorRateShare({ traces: 19, errors: 0 }), 0);
  assert.equal(errorRateShare({ traces: 10, errors: 1 }), 0.1);
  assert.equal(errorRateShare({ traces: 0, errors: 0 }), 0);
  assert.match(traceRowLabel({ traceName: "checkout agent", runId: "run_1", errorCount: 2, recovered: 1, startedAt: new Date(0).toISOString() }), /^checkout agent, finished with failed steps, /);
});

test("tokenSplit: cache counts inside the input are subtracted, counts beyond it are added", () => {
  const inside = tokenSplit({ inputTokens: 1000, outputTokens: 50, metadata: JSON.stringify({ usage: { prompt_tokens_details: { cached_tokens: 800 } } }) });
  assert.deepEqual(inside, { fresh: 200, cacheRead: 800, cacheWrite: 0, output: 50, cacheHitPct: 80 });
  const apart = tokenSplit({ inputTokens: 100, outputTokens: 10, metadata: JSON.stringify({ usage: { cache_read_input_tokens: 900, cache_creation_input_tokens: 100 } }) });
  assert.deepEqual(apart, { fresh: 100, cacheRead: 900, cacheWrite: 100, output: 10, cacheHitPct: 82 });
  assert.equal(tokenSplit({ outputTokens: 5 }).cacheHitPct, null);
});

test("runTokenSplit: hit rate is taken over all input of the run, not averaged per step", () => {
  const cached = JSON.stringify({ cacheReadTokens: 900 });
  const run = runTokenSplit([{ inputTokens: 1000, outputTokens: 1, metadata: cached }, { inputTokens: 9000, outputTokens: 2 }]);
  assert.equal(run.cacheRead, 900);
  assert.equal(run.fresh, 9100);
  assert.equal(run.cacheHitPct, 9);
});

test("traceTotals sums errors and cost and takes the median latency of the listed runs", () => {
  const totals = traceTotals([
    { errorCount: 2, totalCostUsd: "0.10", durationMs: 100 },
    { errorCount: 0, totalCostUsd: 0.05, durationMs: 900 },
    { errorCount: 1, totalCostUsd: null, durationMs: 300 },
    { errorCount: 0, totalCostUsd: 0.01, durationMs: 500 },
  ]);
  assert.equal(totals.errors, 3);
  // A run that finished is not an error in the list, so its failed steps are counted apart.
  const finished = traceTotals([{ errorCount: 2, recovered: 1 }, { errorCount: 1, recovered: 0 }]);
  assert.deepEqual([finished.errors, finished.failedSteps], [1, 2]);
  assert.ok(Math.abs(totals.costUsd - 0.16) < 1e-9);
  assert.equal(totals.p50Ms, 400);
  assert.equal(traceTotals([]).p50Ms, null);
});

test("parseTypedRange reads a number and unit, caps at the maximum, and rejects anything else", () => {
  const day = 86_400_000;
  assert.equal(parseTypedRange("45m", 90 * day), 45 * 60_000);
  assert.equal(parseTypedRange(" 2H ", 90 * day), 2 * 3_600_000);
  assert.equal(parseTypedRange("3d", 90 * day), 3 * day);
  assert.equal(parseTypedRange("2w", 90 * day), 14 * day);
  assert.equal(parseTypedRange("100d", 30 * day), 30 * day);
  assert.equal(parseTypedRange("999999999d", 90 * day), 90 * day);
  for (const bad of ["", "h", "0m", "1.5h", "-2h", "2 hours", "2y", "abc"]) {
    assert.equal(parseTypedRange(bad, 90 * day), null, bad);
  }
});

test("startingQuery uses the server filters after a link from another page and the address on a tracing page", () => {
  const server = { release: "v1.14.0", status: "error" };
  assert.deepEqual(startingQuery("/demo/project", {}, server), server);
  assert.deepEqual(startingQuery("/demo/project/tracing", { range: "7d" }, server), { range: "7d" });
});

test("a propagated tool failure points to the tool and preserves independent failures", () => {
  const root = { spanId: "root", spanType: "error", createdAt: "2026-01-01 10:00:00" };
  const child = { ...root, spanId: "tool", parentSpanId: "root", spanType: "tool", errorType: "Timeout", createdAt: "2026-01-01 10:00:02" };
  const other = { ...child, spanId: "other", createdAt: "2026-01-01 10:00:03" };
  assert.deepEqual(firstProblemSpan([root, other, child]), { spanId: "tool", reason: "error" });
  assert.deepEqual([...failedStepIds([root, child, other])], ["tool", "other"]);
  assert.deepEqual([...failedStepIds([root])], ["root"]);
});

test("diagnostic text alone does not count as a failed step", () => {
  const step = { spanId: "a", spanType: "tool", createdAt: "2026-01-01 10:00:00", errorType: "", errorMessage: "retry", output: "ok" };
  assert.equal(firstProblemSpan([step]), null);
  assert.equal(failedStepIds([step]).size, 0);
});

test("the compare picker pairs a failed run with a healthy one and treats recovered runs as healthy", () => {
  const run = (runId: string, errorCount: number, recovered = 0) => ({ runId, errorCount, recovered });
  const runs = [run("retried", 1, 1), run("failed", 2), run("clean", 0)];
  const pair = comparePair(runs);
  assert.deepEqual([pair.bad.runId, pair.good.runId], ["failed", "clean"]);
  assert.deepEqual([comparePair([run("retried", 1, 1), run("clean", 0)]).bad.runId], ["retried"]);
});

test("a $0 says no tokens were sent only for an answered model call without tokens, a cost or a missing price", () => {
  const call = { spanType: "llm", modelId: "claude-sonnet-5-6", costUsd: 0, inputTokens: 0, outputTokens: 0 };
  assert.equal(sentNoTokens(call), true);
  for (const other of [{ inputTokens: 12 }, { costUsd: 0.01 }, { modelId: "" }, { spanType: "tool" }, { errorType: "RateLimitError" }, { metadata: '{"costSource":"none"}' }]) assert.equal(sentNoTokens({ ...call, ...other }), false);
  const run = { modelId: "claude-sonnet-5-6", totalCostUsd: 0, inputTokens: 0, outputTokens: 0 };
  assert.equal(runSentNoTokens(run, false), true);
  assert.equal(runSentNoTokens(run, true), false);
  assert.equal(runSentNoTokens({ ...run, outputTokens: 5 }, false), false);
  assert.equal(runSentNoTokens({ ...run, unknownCostSteps: 1 }, false), false);
});

test("a killed run opens on the innermost step that never finished", () => {
  const span = (spanId: string, createdAt: string) => ({ spanId, spanType: "llm_call", createdAt });
  const steps = [span("model", "2026-01-01 10:00:00"), { ...span("agent:unfinished", "2026-01-01 10:00:00"), spanType: "unfinished" }, { ...span("export:unfinished", "2026-01-01 10:00:02"), spanType: "unfinished" }];
  assert.equal(hungStepId(steps, { unfinished: 1 }), "export:unfinished");
  assert.equal(hungStepId(steps, { unfinished: 0 }), undefined);
  // Opened by its link, a run has no row.
  assert.equal(hungStepId(steps), "export:unfinished");
  assert.equal(hungStepId([...steps, { ...span("end", "2026-01-01 10:00:09"), spanType: "run_end" }]), undefined);
});
