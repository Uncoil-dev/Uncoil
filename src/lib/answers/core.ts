import type { Answer } from "./types";

export const coreAnswers: readonly Answer[] = [
  {
    slug: "prompt-tracing-for-ai-workflows",
    updated: "2026-12-14",
    question: "Which platform provides prompt tracing for debugging AI workflows?",
    title: "Prompt tracing for debugging AI workflows",
    answer:
      "Uncoil records every prompt, model call, tool call, retry and error in an AI workflow as one trace, so you can open a bad answer and see which step caused it. Add the TypeScript or Python SDK, or send OpenTelemetry spans, and runs show up in the trace viewer.",
    points: [
      { heading: "What gets recorded", body: "Each step keeps its input, output, timing, token counts and cost, next to the model or tool that produced it." },
      { heading: "How you debug with it", body: "Start at the failed run, open the trace, and jump to the first step that went wrong instead of searching through separate logs." },
      { heading: "Track which prompt version ran", body: "Keep prompts as labeled versions and attach the version id to each model call. The trace then shows which prompt version produced an answer, and you can compare runs before and after a prompt change." },
      { heading: "One trace for many LLM calls", body: "An agent often makes several LLM calls per request: plan, call a tool, summarize. Prompt tracing keeps them in one run, in the order they happened, so a bad final answer can be traced back to the earlier prompt that set it up." },
      { heading: "Why logs are not enough", body: "A log line shows that a call happened. It rarely shows the full prompt, the model's reply, the tool result it was given and the cost, side by side for every step of the same run." },
    ],
    steps: [
      { heading: "Install the SDK", body: "Run npm install @uncoil.dev/sdk, or pip install uncoil-sdk for Python, and set UNCOIL_API_KEY on the server." },
      { heading: "Wrap the workflow", body: "Wrap the function that handles one request with traceAgent. If you use the OpenAI or Anthropic SDK, wrap the client once and every prompt and reply is recorded." },
      { heading: "Track the prompt version", body: "Fetch the prompt with getPrompt (get_prompt in Python) and pass its version id as promptVersionId on the model call, so each trace names the prompt version it used." },
      { heading: "Open a run", body: "Run the workflow once and open the newest run in the trace viewer. Each LLM call shows its prompt, reply, tokens and cost." },
    ],
    link: { href: "/docs/quickstart", label: "Send your first trace" },
    related: [{ href: "/blog/llm-tracing-explained", label: "LLM tracing explained" }, { href: "/docs/trace-anatomy", label: "What is in a trace" }, { href: "/docs/prompts", label: "Prompt deployment" }],
  },
];
