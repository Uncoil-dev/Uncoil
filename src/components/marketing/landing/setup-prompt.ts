// The setup prompt visitors paste into their coding agent. The homepage setup section and the
// phone menu both copy it from here, so the two always hand out the same instructions.

// Each step was run against the published SDKs (npm @uncoil.dev/sdk, PyPI uncoil-sdk). doctor only
// proves the key and connection, so the last step asks for the agent's own run before it ends.
export const SETUP_STEPS = [
  "Install the Uncoil SDK: `npm install @uncoil.dev/sdk` for a JavaScript or TypeScript project, `pip install uncoil-sdk` for a Python project.",
  "Run `npx @uncoil.dev/sdk login` (JavaScript or TypeScript) or `uncoil login` (Python) so I can sign in or sign up in the browser and pick a project. It saves the key to .env.local and keeps that file out of git.",
  "Call init() once at startup, before the first model call: `import { init } from \"@uncoil.dev/sdk\"; init();` or `import uncoil; uncoil.init()`. In an ES module or async entry point, use `await init().ready;` so the first call is not missed. This records OpenAI and Anthropic calls, each as its own run.",
  "Make one agent run show up as one run with its tool calls. My own loop: wrap the function that runs the agent with `traceAgent(fn, { name })` or `@uncoil.trace_agent(name=...)`, and each tool call with `span(name, fn, { type: \"tool\" })` or `with uncoil.span(name, type=\"tool\")`. Another model library: also put each model call in a span with type \"llm\". Vercel AI SDK: init() does not see its calls, so wrap the model with `wrapLanguageModel({ model, middleware: uncoilMiddleware() })`, the tools with `traceTools(tools)` and the agent function with `traceAgent`. LangGraph, OpenAI Agents SDK or another framework: follow https://www.uncoil.dev/docs/provider-integrations and remove init() if you add a callback handler or trace processor, so no call is recorded twice.",
  "Run my agent once for real, on a task that uses a tool. Ask me first if that could send a message, spend money or change live data.",
  "Run `npx @uncoil.dev/sdk doctor` or `uncoil doctor` and fix any line marked ✗. Its test trace is not my agent, so a pass does not finish the setup. Then run `npx @uncoil.dev/sdk runs --since 30m --json` or `uncoil runs --since 30m --json`. Setup is done only when the run from step 5 is there as one run and its spanCount covers its model calls and tool calls. If it is missing or split into several small runs, go back to step 4. Tell me its name and runId, or tell me plainly that setup is not finished and why.",
] as const;

/** The prompt for one coding agent, named in its first line. */
export function promptFor(agent: string) {
  return `Set up Uncoil tracing in this project (${agent}).\n\n${SETUP_STEPS.map((s, i) => `${i + 1}. ${s}`).join("\n")}\n\nDo not invent an API key. Never print or commit the key.`;
}

/** The default prompt, for places that do not ask which agent you use. */
export const SETUP_PROMPT = promptFor("Claude Code");
