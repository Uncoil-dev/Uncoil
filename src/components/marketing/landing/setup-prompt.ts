// The setup prompt visitors paste into their coding agent. The homepage setup section and the
// phone menu both copy it from here, so the two always hand out the same instructions.

// Each step was run against the published SDKs (npm @uncoil.dev/sdk, PyPI uncoil-sdk). doctor only
// proves the key and connection, so step 6 asks for the agent's own run before setup counts as done.
export const SETUP_STEPS = [
  "Install the Uncoil SDK as a dependency of this project: `npm install @uncoil.dev/sdk` for JavaScript or TypeScript, `pip install \"uncoil-sdk[login]\"` for Python. Use the project's own package manager. For Python, install into its virtual environment and add `uncoil-sdk` to requirements.txt or pyproject.toml.",
  "Run `npx @uncoil.dev/sdk login` (JavaScript or TypeScript) or `uncoil login` (Python) so I can sign in or sign up in the browser and pick a project. It waits for me for up to 10 minutes, so run it in the background and show me the address and code it prints. It saves the key to .env.local and keeps that file out of git.",
  "Call init() once at startup, before the first model call (skip this step for the Vercel AI SDK and for calls made with plain fetch or requests, which it does not see): `import { init } from \"@uncoil.dev/sdk\"; init();` or `import uncoil; uncoil.init()`. In an ES module or async entry point, use `await init().ready;` so the first call is not missed. This records OpenAI and Anthropic calls, each as its own run.",
  "Make one agent run show up as one run with its tool calls. My own loop: wrap the agent function with `traceAgent(fn, { name })` or `@uncoil.trace_agent(name=...)`, and each tool call with `span(name, fn, { type: \"tool\", input: args })` or `with uncoil.span(name, type=\"tool\", input=args) as step:` and `step.set_output(result)`. Model calls with plain fetch or requests: do the same with type \"llm\", and set the model and tokens from the reply, or the cost is missing: `step.set({ model, inputTokens, outputTokens })` or `step.set(model=..., input_tokens=..., output_tokens=...)`. Vercel AI SDK: add `uncoilMiddleware()` to the model, `traceTools(tools)` and `traceAgent`. LangGraph, OpenAI Agents SDK or another library: follow https://www.uncoil.dev/docs/provider-integrations, and remove init() if you add a callback or trace processor.",
  "Run my agent once for real, on a task that uses a tool. Ask me first if that could send a message, spend money or change live data.",
  "Run `npx @uncoil.dev/sdk doctor` or `uncoil doctor` and fix any line marked ✗. Ignore a hint to install a model library this project does not use. Its test trace is not my agent, so a pass is not the finish. Then run `npx @uncoil.dev/sdk runs --since 30m --json` or `uncoil runs --since 30m --json`. Setup is done only when the run from step 5 is there as one run (check its start time, older runs are listed too) and its spanCount covers its model and tool calls. If not, go back to step 4, or tell me plainly that setup is not finished.",
  "Tell me which files you changed, and that I have to set UNCOIL_API_KEY where this app is hosted too, because .env.local stays on this computer. My editor does not load that file either: to let you read my runs with the Uncoil trace tools, I start the editor with UNCOIL_API_KEY set.",
] as const;

/** The prompt for one coding agent, named in its first line. */
export function promptFor(agent: string) {
  return `Set up Uncoil tracing in this project (${agent}).\n\n${SETUP_STEPS.map((s, i) => `${i + 1}. ${s}`).join("\n")}\n\nDo not invent an API key. Never print or commit the key.`;
}

/** The default prompt, for places that do not ask which agent you use. */
export const SETUP_PROMPT = promptFor("Claude Code");
