type Lang = "python" | "typescript";

/**
 * The Claude Agent SDK makes its model calls in a separate Claude Code process, so init() records
 * nothing of it. Every place that tells people to call init() also shows this tracer.
 */
export const CLAUDE_AGENT_CODE: Record<Lang, string> = {
  python: `# Claude Agent SDK: init() does not see it. Use this instead:
#   # a new tracer for each query()
#   tracer = uncoil.claude_agent_tracer(name="my-agent")
#   # add the options you have today
#   options = ClaudeAgentOptions(hooks=tracer.hooks())
#   run = query(prompt=prompt, options=options)
#   async for message in tracer.watch(run, prompt=prompt):
#       ...  # your loop, as it is today`,
  typescript: `// Claude Agent SDK: init() does not see it. Use this instead:
//   import { UncoilClaudeAgent } from "@uncoil.dev/sdk";
//   // a new tracer for each query()
//   const tracer = new UncoilClaudeAgent({ name: "my-agent" });
//   // add the options you have today
//   const options = { hooks: tracer.hooks() };
//   const run = query({ prompt, options });
//   for await (const message of tracer.watch(run, prompt)) {
//     // your loop, as it is today
//   }`,
};

/** The same instruction as one line for a coding agent. */
export const CLAUDE_AGENT_PROMPT: Record<Lang, string> = {
  python:
    'If the project uses the Claude Agent SDK, leave uncoil.init() out, because it does not see this SDK. For each query() make a new tracer = uncoil.claude_agent_tracer(name="my-agent"), add tracer.hooks() to the hooks in ClaudeAgentOptions, and loop over tracer.watch(query(prompt=prompt, options=options), prompt=prompt).',
  typescript:
    'If the project uses the Claude Agent SDK, leave init() out, because it does not see this SDK. For each query() make a new tracer = new UncoilClaudeAgent({ name: "my-agent" }) from @uncoil.dev/sdk, add tracer.hooks() to the hooks in its options, and loop over tracer.watch(query({ prompt, options }), prompt).',
};
