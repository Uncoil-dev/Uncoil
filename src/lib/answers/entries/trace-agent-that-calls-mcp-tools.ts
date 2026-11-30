import type { Answer } from "../types";

export const traceMcpToolCalls: Answer = {
  slug: "trace-agent-that-calls-mcp-tools",
  question: "How do I trace an agent that calls MCP tools?",
  title: "Tracing an agent that calls MCP tools",
  answer:
    "Wrap the function that sends each MCP tool call so it is recorded as a tool step. Each step then shows the tool name, the input you passed, the result or error, and how long the call took.",
  steps: [
    { heading: "Install the SDK", body: "Add the TypeScript package @uncoil.dev/sdk or the Python package uncoil to the project that runs the agent." },
    { heading: "Find the call site", body: "Locate the function in your agent that sends a tool call to the MCP client and returns its result." },
    { heading: "Wrap it as a tool step", body: "In TypeScript, pass the function to traceTools or observe. In Python, use observe or open span(type=\"tool\") around the call." },
    { heading: "Run the agent and open the run", body: "Each MCP call appears as a tool step in the run's trace, with its input, output, error and duration." },
  ],
  code: [
    {
      label: "TypeScript",
      text: `import { traceTools } from "@uncoil.dev/sdk";

// callMcpTool is your own function that sends the call to the MCP client.
const tools = traceTools({
  searchDocs: (args: { query: string }) =>
    callMcpTool("search_docs", args),
});

await tools.searchDocs({ query: "refund policy" });`,
    },
    {
      label: "Python",
      text: `import uncoil

# call_mcp_tool is your own function that sends the call to the MCP client.
def search_docs(query):
    with uncoil.span("search_docs", type="tool", input=query) as step:
        result = call_mcp_tool("search_docs", {"query": query})
        step.set_output(result)
        return result`,
    },
  ],
  points: [
    { heading: "Name steps after the MCP tool", body: "Use the MCP tool name as the step name so the same tool groups together across runs." },
    { heading: "Errors stay visible", body: "If the call throws, the step records the error and the exception still reaches your agent." },
    { heading: "Model calls are separate", body: "Wrap the model client as well if you want the model calls that choose each tool in the same trace." },
  ],
  link: { href: "/docs/tool-calls", label: "Read the tool call docs" },
  related: [
    { href: "/product/tool-calls", label: "Tool call tracing" },
    { href: "/answers/debug-failing-ai-agent-run", label: "Debugging a failing AI agent run" },
    { href: "/answers/find-costliest-tool-or-model-call", label: "Finding the costliest call in an agent" },
  ],
};
