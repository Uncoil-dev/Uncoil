import { createOpenAI } from "@ai-sdk/openai";
import { Agent } from "@mastra/core/agent";
import { createTool } from "@mastra/core/tools";
import { Mastra } from "@mastra/core/mastra";
import { Observability } from "@mastra/observability";
import { z } from "zod";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { mastraGuard, traceAgent, UncoilMastraExporter } from "../src/index";
import { MockIngest, MockProvider, byType, isOneTree } from "./helpers";

const provider = new MockProvider();
const ingest = new MockIngest();
beforeAll(async () => {
  await provider.start();
  await ingest.start();
  // The returned function is the suite teardown.
  return async () => { await provider.stop(); await ingest.stop(); };
});
beforeEach(() => { ingest.reset(); });

const lookup = createTool({
  id: "lookup",
  description: "look something up",
  inputSchema: z.object({ q: z.string() }),
  execute: async (input: any) => ({ found: input?.q ?? input?.context?.q }),
});

function build(tools = { lookup }, extra: Record<string, unknown> = {}, exporterOptions = {}) {
  const agent = new Agent({
    id: "support-agent",
    name: "support-agent",
    instructions: "Be brief.",
    model: createOpenAI({ apiKey: "sk-lab", baseURL: `${provider.url}/v1` }).chat("gpt-4o-mini") as any,
    tools,
    ...extra,
  });
  const mastra = new Mastra({
    agents: { agent },
    logger: false,
    observability: new Observability({ configs: { default: { serviceName: "lab", exporters: [new UncoilMastraExporter({ client: ingest.client(), ...exporterOptions })] } } }),
  } as any);
  return mastra.getAgent("agent");
}

describe("Mastra agent with the Uncoil exporter", () => {
  it("records one agent run with a model step under it", async () => {
    provider.reset({ kind: "text", text: "Hello from mastra", input: 17, output: 5 });
    const result = await build().generate("hi");
    expect(result.text).toBe("Hello from mastra");
    await new Promise((r) => setTimeout(r, 100));
    const spans = await ingest.collected();
    expect(ingest.rejected).toEqual([]);
    expect(new Set(spans.map((s) => s.runId)).size).toBe(1);
    expect(isOneTree(spans)).toBe(true);
    const llm = byType(spans, "llm_call");
    expect(llm.length).toBeGreaterThanOrEqual(1);
    expect(llm[0]).toMatchObject({ inputTokens: 17, outputTokens: 5 });
  });

  it("records a tool call between two model steps", async () => {
    provider.reset(
      { kind: "tools", calls: [{ name: "lookup", args: { q: "uncoil" } }], input: 20, output: 6 },
      { kind: "text", text: "found it", input: 40, output: 4 },
    );
    await build().generate("find uncoil");
    await new Promise((r) => setTimeout(r, 100));
    const spans = await ingest.collected();
    expect(isOneTree(spans)).toBe(true);
    expect(byType(spans, "tool_call").map((s) => s.toolName)).toEqual(expect.arrayContaining([expect.stringContaining("lookup")]));
    expect(byType(spans, "llm_call").reduce((n, s) => n + (s.inputTokens ?? 0), 0)).toBe(60);
  });

  it("records a streamed run", async () => {
    provider.reset({ kind: "text", text: "streamed from mastra", input: 12, output: 4 });
    const stream = await build().stream("hi");
    let text = "";
    for await (const chunk of stream.textStream) text += chunk;
    expect(text).toBe("streamed from mastra");
    await new Promise((r) => setTimeout(r, 100));
    const spans = await ingest.collected();
    const llm = byType(spans, "llm_call");
    expect(llm[0]).toMatchObject({ inputTokens: 12, outputTokens: 4 });
    expect(isOneTree(spans)).toBe(true);
  });

  it("records a failing tool as an error step and the run still ends", async () => {
    const broken = createTool({ id: "lookup", description: "x", inputSchema: z.object({ q: z.string() }), execute: async () => { throw new Error("index offline"); } });
    provider.reset(
      { kind: "tools", calls: [{ name: "lookup", args: { q: "x" } }], input: 20, output: 6 },
      { kind: "text", text: "sorry", input: 40, output: 4 },
    );
    await build({ lookup: broken }).generate("find");
    await new Promise((r) => setTimeout(r, 100));
    const spans = await ingest.collected();
    const failed = spans.filter((s) => s.errorType);
    expect(failed.length).toBeGreaterThan(0);
    expect(failed.some((s) => /index offline/.test(String(s.errorMessage)))).toBe(true);
  });

  it.each([true, false])("a cost cap stops the agent only with mastraGuard (%s)", async (helper) => {
    const calls = (n: number) => ({ kind: "tools" as const, calls: [{ name: "lookup", args: { q: `q${n}` } }] });
    provider.reset(calls(1), calls(2), calls(3), calls(4), { kind: "text", text: "the answer" });
    const agent = build({ lookup }, helper ? { defaultOptions: mastraGuard } : {}, { calculateCost: () => 1 });
    const run = traceAgent(async () => (await agent.generate("go", { maxSteps: 10 })).text, { client: ingest.client(), guard: { maxCostUsd: 2 } } as any);
    if (helper) await expect(run()).rejects.toMatchObject({ name: "GuardStopError", reason: "max_cost_usd" });
    else expect(await run()).toBe("the answer");
    expect(provider.requests).toHaveLength(helper ? 2 : 5);
  });

  it("ends as stopped when one agent was stopped, even if one without mastraGuard finished", async () => {
    const lookupCall = (n: number) => ({ kind: "tools" as const, calls: [{ name: "lookup", args: { q: `q${n}` } }] });
    provider.reset(lookupCall(1), lookupCall(2), { kind: "text", text: "first answer" }, { kind: "text", text: "second answer" });
    const [loose, guarded] = [{}, { defaultOptions: mastraGuard }].map((extra) => build({ lookup }, extra, { calculateCost: () => 1 }));
    const run = traceAgent(async () => [(await loose.generate("go")).text, (await guarded.generate("go")).text], { client: ingest.client(), guard: { maxCostUsd: 2 } } as any);
    await expect(run()).rejects.toMatchObject({ name: "GuardStopError", reason: "max_cost_usd" });
    expect(provider.requests).toHaveLength(3);
  });
});
