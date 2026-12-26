import { api } from "convex/_generated/api";
import { givesAnswers } from "@/lib/ai-probe";
import { getConvexClient } from "@/lib/convex";
import { AI_CHECKS_ON_SALE } from "@/lib/ai-check-packs";
import { hostedKey } from "@/lib/hosted-keys";
import { DEFAULT_SMALL_MODEL } from "@/lib/llm-providers";

const YES_MS = 10 * 60_000;
const NO_MS = 60_000;
let last: { until: number; answer: Promise<boolean> } | null = null;

/**
 * Whether AI checks may be sold: never while sales are switched off, and otherwise only while both places that use them give answers, test runs on this server and AI
 * judges in Convex, each with its own key. It is asked when someone opens Billing or buys, and one result is shared for
 * ten minutes (one minute after a no, so sales come back soon after a fix). Nothing runs when nobody looks.
 */
export function aiChecksForSale(now = Date.now()): Promise<boolean> {
  if (!AI_CHECKS_ON_SALE) return Promise.resolve(false);
  if (last && now < last.until) return last.answer;
  const answer = Promise.all([
    givesAnswers(hostedKey("OPENAI_API_KEY"), DEFAULT_SMALL_MODEL),
    getConvexClient().action(api.aiChecks.judgesAnswer, { serverSecret: process.env.EVALUATION_INTERNAL_SECRET ?? "" }).catch(() => false),
  ]).then((answers) => answers.every(Boolean));
  const entry = { until: now + YES_MS, answer };
  last = entry;
  void answer.then((yes) => { if (!yes) entry.until = now + NO_MS; });
  return answer;
}

export function forgetAiChecksSale() {
  last = null;
}
