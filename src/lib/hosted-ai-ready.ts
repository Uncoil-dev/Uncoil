import { api } from "convex/_generated/api";
import { givesAnswers } from "@/lib/ai-probe";
import { getConvexClient } from "@/lib/convex";
import { hostedAltKey, hostedKey } from "@/lib/hosted-keys";
import { altTarget } from "@/lib/llm-chain";
import { DEFAULT_SMALL_MODEL } from "@/lib/llm-providers";
import { DEFAULT_OPENAI_MODEL } from "@/lib/openai-chat";
import { isSelfHosted } from "@/lib/self-hosted";

const YES_MS = 10 * 60_000;
const NO_MS = 60_000;

/** Keeps one answer for ten minutes, or one minute after a no, so a fix shows soon. Nothing runs when nobody asks. */
function remembered(probe: () => Promise<boolean>) {
  let last: { until: number; answer: Promise<boolean> } | null = null;
  const ask = (now = Date.now()) => {
    if (last && now < last.until) return last.answer;
    const entry = { until: now + YES_MS, answer: probe().catch(() => false) };
    last = entry;
    void entry.answer.then((yes) => { if (!yes) entry.until = now + NO_MS; });
    return entry.answer;
  };
  return Object.assign(ask, { forget: () => { last = null; } });
}

/** Whether chats and explanations on Uncoil's key get answers. A self-hosted copy is not probed, because the calls would be on its owner's bill. */
export const hostedChatWorks = remembered(async () => {
  const alt = hostedAltKey();
  const key = alt ?? hostedKey("UNCOIL_ASK_AI_API_KEY", "TRACIFY_ASK_AI_API_KEY", "OPENAI_API_KEY");
  if (!key || isSelfHosted()) return Boolean(key);
  if (!alt) return givesAnswers(key, process.env.UNCOIL_ASK_AI_MODEL || process.env.TRACIFY_ASK_AI_MODEL || DEFAULT_OPENAI_MODEL);
  const target = altTarget("AI check-up", process.env.ASK_AI_ALT_MODEL);
  return target ? givesAnswers(alt, target.model, target.baseUrl) : false;
});

/** Whether AI judges get answers in both places that run them: test runs on this server and live runs in Convex, each with its own key. */
export const hostedJudgesWork = remembered(async () => {
  if (isSelfHosted()) return true;
  return await givesAnswers(hostedKey("OPENAI_API_KEY"), DEFAULT_SMALL_MODEL)
    && await getConvexClient().action(api.aiChecks.judgesAnswer, { serverSecret: process.env.EVALUATION_INTERNAL_SECRET ?? "" });
});
