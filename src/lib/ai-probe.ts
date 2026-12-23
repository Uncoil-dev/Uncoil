import { hasText } from "./ai-answer.ts";

/** Whether a key gives answers right now. One failed question can be bad luck, so a no needs two. */
export const givesAnswers = async (apiKey: string | undefined, model: string) => Boolean(apiKey) && (await answersOnce(apiKey!, model) || await answersOnce(apiKey!, model));

/**
 * One tiny real question (about $0.000002) that shows whether a key gives answers right now. A list of models or an
 * account page would also load with no credit left.
 */
async function answersOnce(apiKey: string, model: string) {
  try {
    const response = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({ model, max_tokens: 5, messages: [{ role: "user", content: "Say ok" }] }),
      signal: AbortSignal.timeout(5_000),
    });
    return hasText({ response, data: await response.json() });
  } catch {
    return false;
  }
}
