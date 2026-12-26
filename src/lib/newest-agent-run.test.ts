import { describe, expect, it } from "vitest";
import { pickAgentRun, ranATool, type ModelCall, type RunTimes } from "./newest-agent-run";

const MINUTE = 60_000;
const run = (runId: string, startMs: number, extra: Partial<RunTimes> = {}): RunTimes => ({ runId, startMs, endMs: startMs + 1000, modelSteps: 4, bareCall: false, ...extra });
const bare = (runId: string, startMs: number) => run(runId, startMs, { endMs: startMs + 100, modelSteps: 1, bareCall: true });

describe("pickAgentRun", () => {
  it.each([
    ["the newest agent run", [run("new", 5000), run("old", 0)], "new"],
    ["a lone call when there is no agent run", [bare("b2", 10), bare("b1", 0)], "b2"],
    ["an agent run over a chat title written after it", [bare("title", 3000), run("agent", 0)], "agent"],
    ["an agent run over a chat title written during it", [bare("title", 500), run("agent", 0)], "agent"],
    ["a lone call over an agent run from hours before", [bare("now", 120 * MINUTE), run("before", 0)], "now"],
    ["a lone call when every call of the agent run was recorded twice", [bare("b2", 600), bare("b1", 10), run("agent", 0, { modelSteps: 2 })], "b2"],
    ["an agent run over a chat title and follow-up suggestions written after it", [bare("b2", 9000), bare("b1", 8000), run("agent", 0, { modelSteps: 2 })], "agent"],
  ])("picks %s", (_name, runs, expected) => {
    expect(pickAgentRun(runs)?.runId).toBe(expected);
  });

  it("finds nothing in an empty project", () => expect(pickAgentRun([])).toBeNull());
});

const call = (input: unknown, output: unknown = "", metadata: unknown = {}): ModelCall => ({ input: JSON.stringify(input), output: JSON.stringify(output), metadata: JSON.stringify(metadata) });
const ask = { role: "user", content: "refund" };
const request = { role: "assistant", content: null, tool_calls: [{ id: "call_1", type: "function" }] };
const result = { role: "tool", tool_call_id: "call_1", content: "shipped" };

describe("ranATool", () => {
  it.each([
    ["OpenAI chat", [call([ask], [{ message: request }]), call([ask, request, result])]],
    ["an OpenAI chat stream", [call([ask], "", { toolCalls: [{ id: "call_1", name: "lookup" }] }), call([ask, request, result])]],
    ["OpenAI Responses, where the second call sends only the result", [call("refund", [{ type: "function_call", id: "fc_1", call_id: "call_1" }]), call([{ type: "function_call_output", call_id: "call_1", output: "shipped" }])]],
    ["Anthropic", [call([ask], { content: [{ type: "tool_use", id: "toolu_1" }] }), call([ask, { role: "user", content: [{ type: "tool_result", tool_use_id: "toolu_1", content: "shipped" }] }])]],
    // The Vercel AI SDK middleware stores the names of the requested tools, not their ids.
    ["the Vercel AI SDK", [call({ tools: [], prompt: [ask] }, "", { toolCalls: ["lookup"] }), call({ tools: [], prompt: [ask, { role: "tool", content: [{ type: "tool-result", toolCallId: "c0" }] }] })]],
    // Ids made of digits are masked before they are stored.
    ["masked ids", [call([ask], [{ message: { tool_calls: [{ id: "c[REDACTED_CARD]" }] } }]), call([ask, { ...result, tool_call_id: "c[REDACTED_CARD]" }])]],
  ])("sees a tool result that came back during the run (%s)", (_name, calls) => {
    expect(ranATool(calls)).toBe(true);
    expect(ranATool([...calls].reverse())).toBe(true);
  });

  const history = [{ role: "user", content: "where is it" }, request, result, { role: "assistant", content: "Shipped." }, ask];
  it.each([
    ["a safety check, then a reply whose history holds an earlier result", [call([ask]), call(history)]],
    ["a title from the first message, then a reply whose history starts with it", [call([history[0]], "Order status"), call(history)]],
    ["two calls over the same history", [call(history), call(history, "Done.")]],
    ["no tools at all", [call([ask]), call([ask, { role: "assistant", content: "ok" }, ask])]],
    ["a search the provider ran itself", [call([ask], { content: [{ type: "server_tool_use", id: "srvtoolu_1" }] }), call([ask, { role: "assistant", content: [{ type: "web_search_tool_result", tool_use_id: "srvtoolu_1" }] }])]],
    ["content that was not captured", [call("[not captured]"), call("[not captured]")]],
  ])("does not take this for a tool that ran: %s", (_name, calls) => {
    expect(ranATool(calls)).toBe(false);
  });
});
