import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import type { ConvexHttpClient } from "convex/browser";
import { completeWithFallback } from "@/lib/llm-chain";
import { ownConnectionModel, ownKeyErrorMessage } from "@/lib/llm-providers";
import { openAiUsage, tracedJsonRequest } from "@/lib/llm-trace";
import { providerForKey } from "@/lib/openai-chat";
import { AI_CHECK_LIMIT_MESSAGE } from "@/lib/plan-limits";
import { chatUrl, getProjectLlm, type ProjectLlm } from "@/lib/project-llm";

function hostedKeys() {
  const openai = process.env.UNCOIL_ASK_AI_API_KEY || process.env.OPENAI_API_KEY || "";
  return { alt: process.env.ASK_AI_ALT_API_KEY || undefined, openai: openai && providerForKey(openai) === "openai" ? openai : undefined };
}

export const ownModel = (convex: ConvexHttpClient, projectId: string): Promise<ProjectLlm | null> => getProjectLlm(convex, projectId).catch(() => null);

type Refusal = { status: number; body: { error: string; limit?: true } };

/**
 * One explanation call: on the project's own model connection when it has one, otherwise one AI check on Uncoil's key,
 * taken before the call so the plan's limits and the shared monthly budget always hold.
 */
export async function explainOnce(convex: ConvexHttpClient, projectId: string, own: ProjectLlm | null, prompt: { label: string; system: string; user: string }): Promise<{ text: string } | Refusal> {
  const keys = hostedKeys();
  if (!own && !keys.alt && !keys.openai) return { status: 503, body: { error: "AI explanations are not switched on for this workspace." } };
  if (!own && (await convex.mutation(api.evaluators.useAiCheck, { projectId: projectId as Id<"projects"> })) !== true) {
    return { status: 429, body: { error: AI_CHECK_LIMIT_MESSAGE, limit: true } };
  }
  const { label, system, user } = prompt;
  if (!own) {
    return { text: (await completeWithFallback(label, keys, { alt: process.env.ASK_AI_ALT_MODEL, openai: process.env.UNCOIL_ASK_AI_MODEL || "gpt-4o-mini" }, { system, user, temperature: 0.1, maxOutputTokens: 400, timeoutMs: 20_000 })).text };
  }
  const model = ownConnectionModel(own.provider, own.model, "gpt-4o-mini");
  const { response, data } = await tracedJsonRequest<{ choices?: Array<{ message?: { content?: string } }> }>({ provider: own.provider, model, operation: label, keySource: "project", usage: openAiUsage }, () => fetch(chatUrl(own.baseUrl), {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(25_000),
    headers: { "content-type": "application/json", authorization: `Bearer ${own.apiKey}` },
    body: JSON.stringify({ model, temperature: 0.1, messages: [{ role: "system", content: system }, { role: "user", content: user }] }),
  })).catch(() => ({ response: null, data: null }));
  if (response && !response.ok) return { status: 502, body: { error: ownKeyErrorMessage(response.status) } };
  return { text: data?.choices?.[0]?.message?.content ?? "" };
}
