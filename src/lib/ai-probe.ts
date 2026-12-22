import { hasText } from "./ai-answer.ts";

/**
 * One tiny real question (about $0.000002) that shows whether a key gives answers right now. A list of models or an
 * account page would also load with no credit left.
 */
export async function givesAnswers(apiKey: string | undefined, model: string) {
  if (!apiKey) return false;
  try {
    const response = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({ model, max_tokens: 5, messages: [{ role: "user", content: "Say ok" }] }),
      signal: AbortSignal.timeout(10_000),
    });
    return hasText({ response, data: await response.json() });
  } catch {
    return false;
  }
}
