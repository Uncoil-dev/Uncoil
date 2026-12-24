// The setup prompt visitors paste into their coding agent. The homepage setup section and the
// phone menu both copy it from here, so the two always hand out the same instructions.

// Each step was run against the published SDKs (npm @uncoil.dev/sdk, PyPI uncoil-sdk). doctor is the
// test trace: it checks the key and network, then sends one small run and prints where to find it.
export const SETUP_STEPS = [
  "Install the Uncoil SDK: `npm install @uncoil.dev/sdk` for a JavaScript or TypeScript project, `pip install uncoil-sdk` for a Python project.",
  "Run `npx @uncoil.dev/sdk login` (JavaScript or TypeScript) or `uncoil login` (Python) so I can sign in or sign up in the browser and pick a project. It saves the key to .env.local and keeps that file out of git.",
  "Call init() once at startup, before the first model call: `import { init } from \"@uncoil.dev/sdk\"; init();` or `import uncoil; uncoil.init()`. In an ES module or async entry point, use `await init().ready;` so the very first call is traced on older Node versions. OpenAI and Anthropic calls are then traced. In a Next.js app, also add `serverExternalPackages: [\"@uncoil.dev/sdk\", \"openai\", \"@anthropic-ai/sdk\"]` to next.config, or init() does not see those calls.",
  "Run `npx @uncoil.dev/sdk doctor` (JavaScript or TypeScript) or `uncoil doctor` (Python). It checks the key and network and sends one test trace. Fix any line marked ✗, then tell me the link or run name it prints so I can open the trace.",
] as const;

/** The prompt for one coding agent, named in its first line. */
export function promptFor(agent: string) {
  return `Set up Uncoil tracing in this project (${agent}).\n\n${SETUP_STEPS.map((s, i) => `${i + 1}. ${s}`).join("\n")}\n\nDo not invent an API key. Never print or commit the key.`;
}

/** The default prompt, for places that do not ask which agent you use. */
export const SETUP_PROMPT = promptFor("Claude Code");
