import type { Answer } from "../types";

export const traceMultiAgentSystem: Answer = {
  slug: "trace-a-multi-agent-system",
  updated: "2026-11-30",
  question: "How do I trace a multi-agent system and see the handoffs?",
  title: "Tracing a multi-agent system and its handoffs",
  answer:
    "Record one root run for the whole job and one agent span for each agent. Call each worker inside the span of the agent that hands work to it, so the handoff stays in the same trace and shows up in the trace graph.",
  steps: [
    { heading: "Start one root run", body: "Wrap the entry point, for example the planner, in traceAgent. Every span inside it shares the same run." },
    { heading: "Give each agent a span", body: "Wrap each agent's work in a span of type agent, with the agent's name as the span name." },
    { heading: "Record tool and model calls as children", body: "Use spans of type tool and llm inside the agent span, so each call is attributed to the agent that made it." },
    { heading: "Keep the trace through the handoff", body: "Call the worker from inside the planner's span instead of starting a new run. Parent links follow async context." },
    { heading: "Read it in the trace graph", body: "Open the run and follow the agent spans from the root. A failed handoff shows as the agent span that has an error." },
  ],
  code: [
    {
      label: "TypeScript",
      text: `import { observe, span, traceAgent } from "@uncoil.dev/sdk";

const searchDocs = observe(
  async function searchDocs(query: string) {
    return search(query);
  },
  { type: "tool" },
);

async function worker(task: string) {
  return span("worker", () => searchDocs(task), { type: "agent", input: task });
}

export const planner = traceAgent(async (goal: string) => {
  return span(
    "planner",
    async () => {
      const task = await plan(goal);
      return worker(task);
    },
    { type: "agent", input: goal },
  );
});`,
    },
  ],
  points: [
    { heading: "One trace, many agents", body: "Because the worker is called inside the planner's span, its spans are children of the planner. Starting a separate run for the worker would split the handoff across two traces." },
    { heading: "Span types", body: "Use agent, llm, tool, retrieval or span. The type decides the icon, the filters and how the trace graph groups repeated work." },
  ],
  link: { href: "/docs/trace-anatomy", label: "Read what is in a trace" },
  related: [
    { href: "/blog/multi-agent-orchestration-patterns", label: "Multi-agent orchestration patterns" },
    { href: "/docs/typescript", label: "TypeScript SDK" },
  ],
};
