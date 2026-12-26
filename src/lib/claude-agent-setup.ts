type Lang = "python" | "typescript";

/**
 * The Claude Agent SDK makes its model calls in a separate Claude Code process, so init() records
 * nothing of it. Every place that tells people to call init() also shows this tracer.
 */
export const CLAUDE_AGENT_CODE: Record<Lang, string> = {
  python: `# Claude Agent SDK: init() does not see it. Use this for it:
#   # a new tracer for each query()
#   tracer = uncoil.claude_agent_tracer(name="my-agent")
#   # add your options, and append your own hooks to these lists
#   options = ClaudeAgentOptions(hooks=tracer.hooks())
#   run = query(prompt=prompt, options=options)
#   async for message in tracer.watch(run, prompt=prompt):
#       ...  # your loop, as it is today`,
  typescript: `// Claude Agent SDK: init() does not see it. Use this for it:
//   import { UncoilClaudeAgent } from "@uncoil.dev/sdk";
//   // a new tracer for each query()
//   const tracer = new UncoilClaudeAgent({ name: "my-agent" });
//   // add your options, and append your own hooks to these lists
//   const options = { hooks: tracer.hooks() };
//   const run = query({ prompt, options });
//   for await (const message of tracer.watch(run, prompt)) {
//     // your loop, as it is today
//   }`,
};

/** The same instruction for a coding agent. */
export const CLAUDE_AGENT_PROMPT: Record<Lang, string> = {
  python:
    'If the project uses the Claude Agent SDK, uncoil.init() does not record it. Keep that call only if the project also calls OpenAI, Anthropic or LangChain directly. For each query() make a new tracer = uncoil.claude_agent_tracer(name="my-agent"), pass hooks=tracer.hooks() in ClaudeAgentOptions, and loop over tracer.watch(query(prompt=prompt, options=options), prompt=prompt). If the project has hooks of its own, keep them: append them to the lists in tracer.hooks(), event by event.',
  typescript:
    'If the project uses the Claude Agent SDK, init() does not record it. Keep that call only if the project also calls OpenAI or Anthropic directly. For each query() make a new tracer = new UncoilClaudeAgent({ name: "my-agent" }) from @uncoil.dev/sdk, pass hooks: tracer.hooks() in its options, and loop over tracer.watch(query({ prompt, options }), prompt). If the project has hooks of its own, keep them: append them to the lists in tracer.hooks(), event by event.',
};
