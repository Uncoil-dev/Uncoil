// The setup prompt visitors paste into their coding agent. The homepage setup section and the
// phone menu both copy it from here, so the two always hand out the same instructions.

// Each step was run against the published SDKs (npm @uncoil.dev/sdk, PyPI uncoil-sdk). doctor only
// proves the key and connection, so the last step asks for the agent's own run before it ends.
export const SETUP_STEPS = [
  "Install the Uncoil SDK: `npm install @uncoil.dev/sdk` for a JavaScript or TypeScript project, `pip install \"uncoil-sdk[login]\"` for a Python project.",
  "Run `npx @uncoil.dev/sdk login` (JavaScript or TypeScript) or `uncoil login` (Python) so I can sign in or sign up in the browser and pick a project. It saves the key to .env.local and keeps that file out of git.",
  "Call init() once at startup, before the first model call (skip this step for the Vercel AI SDK): `import { init } from \"@uncoil.dev/sdk\"; init();` or `import uncoil; uncoil.init()`. In an ES module or async entry point, use `await init().ready;` so the first call is not missed. This records OpenAI and Anthropic calls, each as its own run.",
  "Make one agent run show up as one run with its tool calls. My own loop: wrap the agent function with `traceAgent(fn, { name })` or `@uncoil.trace_agent(name=...)`, and each tool call with `span(name, fn, { type: \"tool\" })` or `with uncoil.span(name, type=\"tool\")`. Vercel AI SDK: add `uncoilMiddleware()` to the model, `traceTools(tools)` and `traceAgent`. LangGraph, OpenAI Agents SDK or another library: follow https://www.uncoil.dev/docs/provider-integrations, and remove init() if you add a callback or trace processor.",
  "Run my agent once for real, on a task that uses a tool. Ask me first if that could send a message, spend money or change live data.",
  "Run `npx @uncoil.dev/sdk doctor` or `uncoil doctor` and fix any line marked ✗. Its test trace is not my agent, so a pass is not the finish. Then run `npx @uncoil.dev/sdk runs --since 30m --json` or `uncoil runs --since 30m --json`. Setup is done only when the run from step 5 is there as one run and its spanCount covers its model and tool calls. If not, go back to step 4, or tell me plainly that setup is not finished.",
] as const;

/** The prompt for one coding agent, named in its first line. */
export function promptFor(agent: string) {
  return `Set up Uncoil tracing in this project (${agent}).\n\n${SETUP_STEPS.map((s, i) => `${i + 1}. ${s}`).join("\n")}\n\nDo not invent an API key. Never print or commit the key.`;
}

/** The default prompt, for places that do not ask which agent you use. */
export const SETUP_PROMPT = promptFor("Claude Code");
