import { answers, type Answer } from "@/lib/answers";

export type Topic = { id: string; name: string; asks: string; slugs: readonly string[] };

/** The three things a visitor is usually deciding when they open an answer. */
export const TOPICS: readonly Topic[] = [
  {
    id: "tracing",
    name: "Trace my agent",
    asks: "How do I get every step recorded?",
    slugs: ["prompt-tracing-for-ai-workflows", "trace-llm-calls-without-a-proxy", "trace-a-multi-agent-system", "see-what-your-coding-agent-did"],
  },
  {
    id: "cost",
    name: "Cost and pricing",
    asks: "What will it cost me to run?",
    slugs: ["ai-agent-observability-without-per-seat-pricing", "free-open-source-ai-agent-monitoring", "alert-when-ai-agent-spends-too-much"],
  },
  {
    id: "data",
    name: "Where my data lives",
    asks: "Where do traces go and how long do they stay?",
    slugs: ["keep-ai-agent-traces-in-the-eu", "how-long-are-ai-agent-traces-kept"],
  },
];

/** The answers of one topic, in the topic's order. */
export function answersFor(topic: Topic): Answer[] {
  return topic.slugs.flatMap((s) => answers.filter((a) => a.slug === s));
}

/** What an answer carries beyond its short reply, for the small meta line on its card. */
export function extras(a: Answer): string[] {
  const out: string[] = [];
  if (a.steps) out.push(`${a.steps.length} steps`);
  if (a.code) out.push("code");
  if (a.table) out.push("table");
  if (!out.length) out.push(`${a.points.length} points`);
  return out;
}

/** First sentence of the short answer. */
export function firstSentence(a: Answer): string {
  const i = a.answer.indexOf(". ");
  return i === -1 ? a.answer : a.answer.slice(0, i + 1);
}
