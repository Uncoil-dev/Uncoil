import { coreAnswers } from "./core";
import { trackAgentCosts } from "./entries/track-ai-agent-costs";
import { noPerSeatPricing } from "./entries/ai-agent-observability-without-per-seat-pricing";
import { debugFailingAgentRun } from "./entries/debug-failing-ai-agent-run";
import { traceRetention } from "./entries/how-long-are-ai-agent-traces-kept";
import { whatIsAgentObservability } from "./entries/what-is-ai-agent-observability";
import { traceWithoutProxy } from "./entries/trace-llm-calls-without-a-proxy";
import { findCostliestCall } from "./entries/find-costliest-tool-or-model-call";
import { codingAgentTraces } from "./entries/see-what-your-coding-agent-did";
import { addTracingToAgent } from "./entries/add-tracing-to-openai-or-langgraph-agent";
import { freeOpenSourceMonitoring } from "./entries/free-open-source-ai-agent-monitoring";
import { alertOnAgentSpend } from "./entries/alert-when-ai-agent-spends-too-much";
import { keepTracesInEu } from "./entries/keep-ai-agent-traces-in-the-eu";
import { traceMultiAgentSystem } from "./entries/trace-a-multi-agent-system";
import { sendOpenTelemetryTraces } from "./entries/send-opentelemetry-traces-from-an-ai-agent";
import { faqJsonLd, pageMetadata } from "@/lib/seo";
import type { Answer } from "./types";

export type { Answer };

/**
 * Registry of answer pages. To add one, create a file in ./entries that exports
 * an Answer, then import it and add it to this list.
 */
export const answers: readonly Answer[] = [
  ...coreAnswers,
  trackAgentCosts,
  noPerSeatPricing,
  debugFailingAgentRun,
  traceRetention,
  whatIsAgentObservability,
  traceWithoutProxy,
  findCostliestCall,
  codingAgentTraces,
  addTracingToAgent,
  freeOpenSourceMonitoring,
  alertOnAgentSpend,
  keepTracesInEu,
  traceMultiAgentSystem,
  sendOpenTelemetryTraces,
];

/** FAQPage structured data for an answer page: its question and answer. */
export function answerFaqJsonLd(a: Pick<Answer, "question" | "answer">) {
  return faqJsonLd([{ q: a.question, a: a.answer }]);
}

/** Title, canonical and share-card metadata for an answer page. The description is fitted from the full answer so it ends at a sentence or word boundary. */
export function answerMetadata(a: Answer) {
  return pageMetadata({ title: a.title, description: a.answer, path: `/answers/${a.slug}` });
}
