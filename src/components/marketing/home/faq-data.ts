// The questions under "Quick answers". Each answer is one or two sentences from a page that
// states it: the SDK READMEs (languages, overhead), src/lib/how-we-work.ts and /security (data,
// export, deletion, open source), the plans-and-limits docs page (limits), src/lib/pricing-plans.ts
// (retention) and the billing portal (cancelling).

import { plans } from "../../../lib/pricing-plans.ts";

const plan = (id: string) => plans.find((p) => p.id === id)!;
const [free, pro, team] = [plan("free"), plan("pro"), plan("team")];

export const FAQS: readonly (readonly [string, string])[] = [
  ["What is a span?", "One recorded step in a run: a model call, a tool call, a retrieval. Plans are sized by spans per month."],
  ["Which languages and frameworks work?", "There are SDKs for TypeScript and Python, and anything that exports OpenTelemetry over OTLP HTTP works without one. OpenAI, Anthropic, the Vercel AI SDK, LangChain, LangGraph and CrewAI each have a setup guide."],
  ["Do I have to rewrite my agent?", "No. Call init() once at startup and every OpenAI and Anthropic call is traced, with no client wrapping. In TypeScript, LangChain takes one callback handler and the Vercel AI SDK one middleware."],
  ["Does it slow my agent down?", "Spans are queued and sent in the background, so tracing never waits on the network. In a short script or a serverless handler, call flush() before it exits so the last spans are sent."],
  ["Where is my data kept?", "Traces are stored in a database we run ourselves in Frankfurt, Germany. Queued span events pass through a service in the United States, so there is no claim of end-to-end EU residency. Email, phone, card, SSN and API-key patterns are removed before they leave the EU region. The security page lists every place."],
  ["How long are traces kept, and can I take them out?", `${free.retention} on ${free.name}, ${pro.retention} on ${pro.name} and ${team.retention} on ${team.name}. A project admin can download everything as one JSON file, or delete the project and its traces at any time.`],
  ["What happens when I reach the limit?", "On Free, Uncoil stops saving new spans until the limit resets, keeps what is saved and tells you at 80%. Pro and Team get a 10% buffer above the included spans, and you are never billed extra for going over."],
  ["How do I cancel?", "Open Manage billing on the billing page. It opens Stripe, where you change plan, card or cancel. Free needs no card."],
  ["Is it open source?", "Yes. The code is public on GitHub under the MIT license, and the docs explain how to self-host it."],
];
