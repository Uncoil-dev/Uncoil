import { Agent, run, addTraceProcessor } from "@openai/agents";
import { UncoilTracingProcessor } from "@uncoil.dev/sdk";

// Each run of the agent below shows up in Uncoil as one trace with its model calls, tools and handoffs.
addTraceProcessor(new UncoilTracingProcessor());

const agent = new Agent({ name: "Assistant", instructions: "Answer in one sentence." });

async function main() {
  const result = await run(agent, "What is tracing?");
  console.log(result.finalOutput);
}
main();
