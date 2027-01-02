import { compilePrompt } from "@/lib/prompt-utils";

/** Sample prompts and canned model answers for the public demo Playground. No network, fully deterministic. */
export const DEMO_PROMPTS = [
  { _id: "p1", name: "support-agent", versions: [
    { _id: "p1v19", version: 19, labels: ["production"], model: "claude-sonnet-5-6", content: "You are the support agent for Northwind.\nAnswer in two sentences or fewer and use only the facts below.\n\nCustomer question: {{question}}\nOrder status: {{order_status}}" },
    { _id: "p1v18", version: 18, labels: [], model: "claude-sonnet-5-6", content: "You are the support agent for Northwind. Be accurate, brief and kind.\n\nCustomer question: {{question}}\nOrder status: {{order_status}}" },
  ] },
  { _id: "p2", name: "refund-agent", versions: [
    { _id: "p2v19", version: 19, labels: ["production"], model: "claude-opus-5-6", content: "You decide refunds for Northwind.\nRefund if the order is under 30 days old and it arrived broken, got lost or was the wrong item. Give the reason in one sentence.\n\nOrder age in days: {{order_age}}\nProblem: {{problem}}" },
    { _id: "p2v18", version: 18, labels: [], model: "claude-opus-5-6", content: "You decide refunds for Northwind. Refund if the order is under 30 days old.\n\nOrder age in days: {{order_age}}\nProblem: {{problem}}" },
  ] },
];

/** What the demo Playground opens with, so the first press of Run shows two real-looking answers side by side. */
export const DEMO_START = {
  source: "support-agent v19",
  text: DEMO_PROMPTS[0]!.versions[0]!.content,
  models: ["claude-sonnet-5-6", "gpt-6.2-sol"],
  values: { question: "Where is my order ORD-48213? It was meant to arrive Tuesday.", order_status: "delayed, with DHL, arrives within two days", order_age: "12", problem: "arrived broken" } as Record<string, string>,
};

/** One answer from a Claude model and one from any other model, for each saved prompt with the values above. */
const ANSWERS: Record<string, [string, string]> = {
  p1v19: ["I'm sorry, ORD-48213 is running late. It is with DHL now and should reach you within two days.", "ORD-48213 is delayed, but DHL has it. Expect it within two days."],
  p1v18: ["I'm sorry ORD-48213 didn't arrive on Tuesday. The order is delayed, and DHL has it now. It should reach you within two days. Thank you for your patience.", "Sorry for the wait! ORD-48213 is delayed and currently with DHL. It should arrive within two days."],
  p2v19: ["Refund: yes. The order is 12 days old and arrived broken, so it meets both conditions.", "Approve the refund, because the item arrived broken and the order is only 12 days old."],
  p2v18: ["Refund: yes. The order is 12 days old, which is under the 30 day limit.", "Approve. 12 days is within 30 days."],
};

const WORDS = (text: string) => text.trim().split(/\s+/).filter(Boolean).length;

function hash(text: string) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** The canned answers for a saved prompt with its first values. A changed prompt gets a plain note instead of a made-up answer. */
export function demoResults(models: string[], compiledPrompt: string) {
  const seed = hash(compiledPrompt);
  const saved = DEMO_PROMPTS.flatMap((prompt) => prompt.versions).find((version) => compilePrompt(version.content, DEMO_START.values).text === compiledPrompt);
  return models.map((model, index) => {
    const output = saved ? ANSWERS[saved._id]![/^claude/i.test(model) ? 0 : 1] : `This is the demo, so your text was not sent to ${model}. In your own project, its answer shows up here.`;
    const inputTokens = Math.max(8, Math.round(WORDS(compiledPrompt) * 1.4));
    const outputTokens = Math.max(8, Math.round(WORDS(output) * 1.4));
    return { model, output, latencyMs: 1100 + ((seed >>> (index * 3)) % 1400), inputTokens, outputTokens };
  });
}
