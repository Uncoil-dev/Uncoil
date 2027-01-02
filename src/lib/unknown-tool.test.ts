import { describe, expect, it } from "vitest";
import { findUnknownTool, unknownToolBehind, type ToolSpan } from "@/lib/unknown-tool";

const at = (second: number) => new Date(Date.UTC(2027, 0, 2, 5, 0, second)).toISOString();
const model = (spanId: string, second: number, input: unknown, output: unknown, metadata: unknown = {}): ToolSpan => ({
  spanId, parentSpanId: "agent", spanType: "llm_call", createdAt: at(second), input: JSON.stringify(input),
  output: typeof output === "string" ? output : JSON.stringify(output), metadata: JSON.stringify(metadata),
});
const tool = (toolName: string, second: number, output = "ok"): ToolSpan => ({ spanId: toolName, parentSpanId: "agent", spanType: "tool_call", toolName, createdAt: at(second), input: "{}", output });
const openAiCall = (name: string, args = "{}") => [{ message: { role: "assistant", content: null, tool_calls: [{ id: "call_1", type: "function", function: { name, arguments: args } }] } }];
const openAi = (name: string, answer: string) => [
  model("asks", 1, [{ role: "user", content: "Hi" }], openAiCall(name)),
  model("ends", 3, [{ role: "user", content: "Hi" }, { role: "assistant", tool_calls: [{ id: "call_1", type: "function", function: { name, arguments: "{}" } }] }, { role: "tool", tool_call_id: "call_1", content: answer }], [{ message: { role: "assistant", content: "Done." } }]),
];
const offers = (...names: string[]) => ({ "gen_ai.tool.definitions": JSON.stringify(names.map((name) => ({ type: "function", name }))) });
const asked = (span: ToolSpan, more: Partial<ToolSpan>) => [{ ...span, ...more }];

describe("findUnknownTool", () => {
  it("reads the refusals that agent frameworks send back to the model", () => {
    for (const said of [
      "Error: web_search is not a valid tool, try one of [lookup_order].", // LangGraph
      "Error: Tool \"web_search\" not found.\n Please fix your mistakes.", // LangGraph in JavaScript
      "{\"error\":\"Unknown tool name: 'web_search'. Available tools: 'lookup_order'\"}", // Pydantic AI
      "AI_NoSuchToolError: Model tried to call unavailable tool 'web_search'. Available tools: lookup_order.", // Vercel AI SDK
      "Tool web_search not found. Please select a tool that is available.", // LlamaIndex
      "Tool not found", // CrewAI
      "Error: No such tool available: web_search", // Claude Agent SDK
      "tool not found: web_search", // fantasy
      "Tool \"web_search\" does not exist",
      "Error: Tool 'web_search' is not available. Available tools: lookup_order",
    ]) expect(findUnknownTool(openAi("web_search", said)), said).toEqual({ spanId: "asks", tool: "web_search", offered: null });
  });

  it("reads the message shapes of Anthropic, the Responses API and LangChain in Python", () => {
    const no = "Unknown tool: web_search";
    const shapes: [unknown, unknown][] = [
      [[{ type: "tool_use", id: "t1", name: "web_search", input: {} }], [{ role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: [{ type: "text", text: no }], is_error: true }] }]],
      [[{ type: "function_call", id: "fc_1", call_id: "c1", name: "web_search", arguments: "{}" }], [{ type: "function_call_output", call_id: "c1", output: no }]],
      [{ generations: [[{ message: { type: "ai", tool_calls: [{ name: "web_search", args: {}, id: "c1", type: "tool_call" }] } }]] }, [[`content='${no}' name='web_search' id='m1' tool_call_id='c1' status='error'`]]],
    ];
    for (const [output, input] of shapes) expect(findUnknownTool([model("asks", 1, [], output), model("ends", 3, input, "Done.")])).toMatchObject({ spanId: "asks", tool: "web_search" });
  });

  it("knows a tool by the name without the prefix a framework adds", () => {
    expect(findUnknownTool(openAi("mcp__shop__web_search", "Unknown tool: web_search"))).toMatchObject({ tool: "mcp__shop__web_search" });
  });

  it("stays silent on other answers, also when they mention a tool that is missing somewhere else", () => {
    for (const said of [
      "order A1 not found", "Error: web_search failed with exit code 1", "Tool 'hammer' not found in the shop", "Function timeout",
      "Tool 'web_search' is not available on your plan", "web_search: 404 page not found", "Invalid tool call web_search: query is required",
      "src/agent.ts:12: throw new Error(\"Unknown tool: web_search\")", "2027-01-01 WARN unknown tool: web_search (client x)\n12 matches",
      `${"line of code\n".repeat(40)}return "Unknown tool: web_search"`,
    ]) expect(findUnknownTool(openAi("web_search", said)), said).toBeNull();
  });

  it("stays silent when a tool that looks up tools finds none, and when the tool was on offer", () => {
    expect(findUnknownTool(openAi("get_function", "Function not found"))).toBeNull();
    const [asks, ends] = openAi("web_search", "Unknown tool: web_search");
    expect(findUnknownTool([{ ...asks, metadata: offers("web_search") }, ends])).toBeNull();
  });

  it("stays silent when the call has a step of its own, and when the refusal is from an earlier run of the chat", () => {
    const [asks, ends] = openAi("web_search", "Unknown tool: web_search");
    expect(findUnknownTool([asks, tool("tool: 'web_search'", 2), ends])).toBeNull();
    expect(findUnknownTool([ends])).toBeNull();
  });

  it("compares the call with the tools that were sent along, when all of them were recorded", () => {
    const [asks] = openAi("web_search", "");
    const unknown = { spanId: "asks", tool: "web_search", offered: ["lookup_order"] };
    expect(findUnknownTool(asked(asks, { metadata: offers("lookup_order") }))).toEqual(unknown);
    expect(findUnknownTool(asked(asks, { metadata: { "llm.tools.0.tool.json_schema": JSON.stringify({ type: "function", function: { name: "lookup_order" } }) } }))).toEqual(unknown);
    expect(findUnknownTool(asked(asks, { input: JSON.stringify({ tools: [{ type: "function", name: "lookup_order" }], prompt: [] }) }))).toEqual(unknown);
    const silent: Partial<ToolSpan>[] = [
      {}, { metadata: offers("web_search") }, { metadata: offers("WebSearch") }, { metadata: offers("shop.web_search") },
      { metadata: { ...offers("lookup_order"), "uncoil.metadata_truncated": 4 } },
      { metadata: { "gen_ai.tool.definitions": "[{\"type\":\"function\",\"name\":\"lookup_order\"},{\"ty… [truncated 900 chars]" } },
      { metadata: offers("lookup_order", "[REDACTED]") }, { input: "[not captured]" },
      { input: JSON.stringify({ tools: [{ name: "lookup_order" }, "… [truncated 900 chars] … 3 items left out"] }) },
      { metadata: { "gen_ai.tool.definitions": JSON.stringify([{ type: "function", name: "lookup_order" }, { type: "mcp", server_label: "shop", name: "shop" }]) } },
    ];
    for (const more of silent) expect(findUnknownTool(asked(asks, more)), JSON.stringify(more)).toBeNull();
  });

  it("stays silent when a call that was not on the list still got a normal answer", () => {
    const [asks, ends] = openAi("web_search", "3 results");
    expect(findUnknownTool([{ ...asks, metadata: offers("lookup_order") }, ends])).toBeNull();
    const [, refused] = openAi("web_search", "KeyError: 'web_search'");
    expect(findUnknownTool([{ ...asks, metadata: offers("lookup_order") }, refused])).toMatchObject({ tool: "web_search" });
  });

  it("leaves out tools that the model's provider runs itself", () => {
    const only = offers("lookup_order");
    for (const output of [[{ type: "server_tool_use", id: "s1", name: "web_search", input: {} }], [{ type: "web_search_call", id: "w1", name: "web_search" }], [{ type: "mcp_call", id: "m1", name: "web_search" }], [{ type: "tool-call", toolCallId: "p1", toolName: "web_search", providerExecuted: true }]])
      expect(findUnknownTool([model("asks", 1, [], output, only)]), JSON.stringify(output)).toBeNull();
    // The AI SDK step lists only names, so one that ran at the provider looks the same as one that did not.
    expect(findUnknownTool([model("asks", 1, { tools: [{ type: "function", name: "lookup_order" }] }, "Found it.", { toolCalls: ["web_search"] })])).toBeNull();
  });
});

describe("unknownToolBehind", () => {
  const agent: ToolSpan = { spanId: "agent", spanType: "agent", toolName: "Support", createdAt: at(0), errorType: "ModelBehaviorError", errorMessage: "Error in agent: ModelBehaviorError", metadata: { tools: ["lookup_order"], handoffs: ["Billing"] } };
  const behind = (name: string, more: Partial<ToolSpan> = {}, args = "{}") => unknownToolBehind([agent, model("asks", 1, [], openAiCall(name, args))].map((span) => (span.spanId === "agent" ? { ...span, ...more } : span)), { ...agent, ...more });

  it("names the tool when the OpenAI Agents SDK stops on it, also with the error text withheld", () => {
    expect(behind("web_search")).toEqual({ spanId: "asks", tool: "web_search", offered: ["lookup_order"] });
    expect(behind("web_search", { errorMessage: "Tool web_search not found in agent Support", metadata: {} })).toMatchObject({ tool: "web_search" });
  });

  it("stays silent on other faults that carry the same error", () => {
    expect(behind("lookup_order")).toBeNull();
    expect(behind("transfer_to_billing")).toBeNull();
    expect(behind("ask_billing", {}, "{\"reason\": ")).toBeNull();
    expect(behind("web_search", { metadata: {} })).toBeNull();
    expect(behind("web_search", { errorType: "TypeError", errorMessage: "x is undefined" })).toBeNull();
  });
});
