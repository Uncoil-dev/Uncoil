import { customerFetch } from "./customer-fetch.ts";
import { openAiUsage, tracedJsonRequest } from "./llm-trace.ts";
import { chatUrl, DEFAULT_SMALL_MODEL, ownChatBody, ownConnectionModel, ownKeyErrorMessage } from "./llm-providers.ts";
import type { ProjectLlm } from "./project-llm.ts";

/** One chat answer from the project's own model connection. `error` is a sentence for the person and is set whenever there is no text. */
export async function askOwnModel(operation: string, own: ProjectLlm, prompt: { system: string; user: string }): Promise<{ text: string; error?: string }> {
  const model = ownConnectionModel(own.provider, own.model, DEFAULT_SMALL_MODEL);
  const { response, data } = await tracedJsonRequest<{ choices?: Array<{ message?: { content?: string | null } }> }>({ provider: own.provider, model, operation, keySource: "project", usage: openAiUsage }, () => customerFetch(chatUrl(own.baseUrl), {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(25_000),
    headers: { "content-type": "application/json", authorization: `Bearer ${own.apiKey}` },
    body: JSON.stringify(ownChatBody(model, [{ role: "system", content: prompt.system }, { role: "user", content: prompt.user }], { temperature: 0.2 })),
  })).catch(() => ({ response: null, data: null }));
  if (response && !response.ok) return { text: "", error: ownKeyErrorMessage(response.status) };
  const text = data?.choices?.[0]?.message?.content?.trim() ?? "";
  return text ? { text } : { text: "", error: "Your own AI connection didn't answer. Try again in a moment." };
}
