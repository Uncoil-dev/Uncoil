import { customerFetch } from "@/lib/customer-fetch";
import type { ConvexHttpClient } from "convex/browser";
import { AI_DOWN_MESSAGE } from "@/lib/ai-answer";
import { startAi } from "@/lib/free-ai";
import { chainCalls, completeWithFallback } from "@/lib/llm-chain";
import { hostedAltKey, hostedKey } from "@/lib/hosted-keys";
import { DEFAULT_SMALL_MODEL, ownChatBody, ownConnectionModel, ownKeyErrorMessage } from "@/lib/llm-providers";
import { openAiUsage, tracedJsonRequest } from "@/lib/llm-trace";
import { providerForKey } from "@/lib/openai-chat";
import { chatUrl, type ProjectLlm } from "@/lib/project-llm";

function hostedKeys() {
  const key = hostedKey("UNCOIL_ASK_AI_API_KEY", "OPENAI_API_KEY");
  return { alt: hostedAltKey(), openai: key && providerForKey(key) === "openai" ? key : undefined };
}

type Refusal = { status: number; body: { error: string; limit?: true } };

/**
 * One explanation call: on the project's own model connection when it has one, otherwise one AI check on Uncoil's key,
 * taken before the call so the plan's limits and the shared monthly budget always hold, and given back when no answer
 * comes that is `readable`.
 */
export async function explainOnce(convex: ConvexHttpClient, projectId: string, own: ProjectLlm | null, prompt: { label: string; system: string; user: string; readable: (text: string) => boolean }): Promise<{ text: string } | Refusal> {
  const keys = hostedKeys();
  if (!own && !keys.alt && !keys.openai) return { status: 503, body: { error: AI_DOWN_MESSAGE } };
  const { label, system, user } = prompt;
  const models = { alt: process.env.ASK_AI_ALT_MODEL, openai: process.env.UNCOIL_ASK_AI_MODEL || DEFAULT_SMALL_MODEL };
  const hosted = { system, user, temperature: 0.1, maxOutputTokens: 800, timeoutMs: 20_000 };
  const ai = await startAi({ convex, projectId, own, check: true, calls: chainCalls(keys, models, hosted) });
  if (!ai.ok) return { status: ai.status, body: { error: ai.error, ...(ai.status === 429 ? { limit: true as const } : {}) } };
  if (!own) {
    const { text } = await ai.run(() => completeWithFallback(label, keys, models, hosted), (result) => prompt.readable(result.text));
    return text ? { text } : { status: 503, body: { error: AI_DOWN_MESSAGE } };
  }
  const model = ownConnectionModel(own.provider, own.model, DEFAULT_SMALL_MODEL);
  const { response, data } = await tracedJsonRequest<{ choices?: Array<{ message?: { content?: string } }> }>({ provider: own.provider, model, operation: label, keySource: "project", usage: openAiUsage }, () => customerFetch(chatUrl(own.baseUrl), {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(25_000),
    headers: { "content-type": "application/json", authorization: `Bearer ${own.apiKey}` },
    body: JSON.stringify(ownChatBody(model, [{ role: "system", content: system }, { role: "user", content: user }], { temperature: 0.1 })),
  })).catch(() => ({ response: null, data: null }));
  if (response && !response.ok) return { status: 502, body: { error: ownKeyErrorMessage(response.status) } };
  return { text: data?.choices?.[0]?.message?.content ?? "" };
}
