// Trace an MCP tool that returns an error without throwing. Run from the project root.
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { UncoilClient, traceTools, type SpanData } from "@uncoil.dev/sdk";

// Inspect just the tool spans locally. Never print arguments or result bodies.
class ConsoleTrace extends UncoilClient {
  override async ingest(span: SpanData) {
    if (span.spanType === "tool_call") console.log(span.toolName, span.errorType ? "failed" : "succeeded");
  }
}

async function main() {
  const cli = createRequire(resolve("package.json")).resolve("@primitivesystemsdev/first-worker/examples/first-worker.mjs");
  const mcp = new Client({ name: "report-planner", version: "1.0.0" });
  const tools = traceTools({
    compare_worker_counts: (jobs: { arrivalMs: number; runMs: number }[]) =>
      mcp.callTool({
        name: "compare_worker_counts",
        arguments: { source: "timings", deadlineMs: 60_000, maxWorkers: 2, jobs },
      }),
  }, { client: new ConsoleTrace({ enabled: false }) });

  try {
    await mcp.connect(new StdioClientTransport({ command: process.execPath, args: [cli, "--mcp"] }));
    // Two reports take 45 seconds each and arrive five seconds apart, listed newest first.
    const jobs = [{ arrivalMs: 5000, runMs: 45_000 }, { arrivalMs: 0, runMs: 45_000 }];
    const rejected = await tools.compare_worker_counts(jobs);
    if (!rejected.isError) throw new Error("Expected the planner to reject unordered arrivals");

    // This is a read-only calculation. Correct the order for the second call.
    const plan = await tools.compare_worker_counts([...jobs].reverse());
    const data: unknown = plan.structuredContent;
    const count = data && typeof data === "object" && "firstOnTimeSlots" in data ? data.firstOnTimeSlots : null;
    if (plan.isError || count !== 2) throw new Error("Expected two workers for these timings");
    console.log("Minimum workers:", count);
  } finally {
    await mcp.close();
  }
}

main().catch(() => { console.error("Check the local planner setup and sample timings."); process.exitCode = 1; });
