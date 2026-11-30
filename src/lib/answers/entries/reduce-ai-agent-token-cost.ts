import type { Answer } from "../types";

export const reduceAgentTokenCost: Answer = {
  slug: "reduce-ai-agent-token-cost",
  question: "How do I cut the token cost of an AI agent?",
  title: "Reducing the token cost of an AI agent",
  answer:
    "Find the step that costs the most, then shrink what it sends: trim repeated context, cache stable prefixes, move easy steps to a cheaper model and cap retries. Measure the same run before and after each change so you know which lever worked.",
  steps: [
    { heading: "Find the costly step first", body: "Rank the spans of an expensive run by cost, and count how many times each step ran. Fix the biggest line before anything else." },
    { heading: "Trim repeated context", body: "Drop old tool results, long system text and history that later calls do not need. Every input token is paid again on each call." },
    { heading: "Cache stable prefixes", body: "Put instructions and reference text that never change at the start of the prompt so your provider can reuse them where it supports caching." },
    { heading: "Use a cheaper model for easy steps", body: "Route classification, extraction and formatting to a smaller model, and keep the larger model for planning and hard reasoning." },
    { heading: "Cap retries", body: "Set a maximum number of retries and a step limit per run. A loop that repeats a large call pays for it every time." },
  ],
  table: {
    caption: "Cost levers and where to measure each",
    columns: ["Lever", "What to compare", "Where to measure"],
    rows: [
      ["Find the costly step", "Cost per span in one run", "Run trace view, sorted by cost"],
      ["Trim repeated context", "Input tokens per call before and after", "Token counter"],
      ["Cache stable prefixes", "Cost of repeated prefixes with and without caching", "Prompt caching calculator"],
      ["Cheaper model for easy steps", "Cost of the same prompt on each model", "Prompt cost checker"],
      ["Cap retries", "Number of repeated spans per run", "Run trace view"],
    ],
  },
  points: [
    { heading: "Change one lever at a time", body: "Rerun the same task after each change and compare cost and output quality, so a saving that breaks answers is caught early." },
    { heading: "Use your provider's prices", body: "Uncoil never guesses a price. Check your provider's current rates and caching rules before you estimate a saving." },
  ],
  link: { href: "/tools/prompt-caching-calculator", label: "Try the prompt caching calculator" },
  related: [
    { href: "/tools/prompt-cost-checker", label: "Prompt cost checker" },
    { href: "/tools/token-counter", label: "Token counter" },
    { href: "/answers/find-costliest-tool-or-model-call", label: "Finding the costliest call in an agent" },
  ],
};
