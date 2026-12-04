import type { Answer } from "@/lib/answers";

export type TopicId = "setup" | "cost" | "data";

export const topics: readonly { id: TopicId; name: string; blurb: string }[] = [
  { id: "setup", name: "Tracing and setup", blurb: "How runs get recorded and what you see." },
  { id: "cost", name: "Cost and plans", blurb: "What it costs and when you get warned." },
  { id: "data", name: "Where your data lives", blurb: "Retention, regions and deletion." },
];

/** Which topic each answer is filed under. A test keeps this in step with the registry. */
export const topicBySlug: Record<string, TopicId> = {
  "prompt-tracing-for-ai-workflows": "setup",
  "trace-llm-calls-without-a-proxy": "setup",
  "trace-a-multi-agent-system": "setup",
  "see-what-your-coding-agent-did": "setup",
  "ai-agent-observability-without-per-seat-pricing": "cost",
  "alert-when-ai-agent-spends-too-much": "cost",
  "free-open-source-ai-agent-monitoring": "cost",
  "how-long-are-ai-agent-traces-kept": "data",
  "keep-ai-agent-traces-in-the-eu": "data",
};

export function answersByTopic(list: readonly Answer[]) {
  return topics.map((t) => ({ ...t, items: list.filter((a) => topicBySlug[a.slug] === t.id) }));
}

/** The opening of an answer for a one-line preview: whole sentences until it is long enough to say something. */
export function preview(text: string, min = 70) {
  let out = "";
  for (const sentence of text.match(/[\s\S]+?[.!?](?=\s|$)/g) ?? [text]) {
    out = out ? `${out} ${sentence.trim()}` : sentence.trim();
    if (out.length >= min) break;
  }
  return out;
}
