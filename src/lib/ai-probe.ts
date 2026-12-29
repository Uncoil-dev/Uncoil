import { hasText } from "./ai-answer.ts";
import { buildOpenAiBody } from "./openai-chat.ts";

const OPENAI_BASE = "https://api.openai.com/v1";

/** Whether a key gives answers right now. One failed question can be bad luck, so a no needs two. */
export const givesAnswers = async (apiKey: string | undefined, model: string, baseUrl = OPENAI_BASE) => Boolean(apiKey) && (await answersOnce(apiKey!, model, baseUrl) || await answersOnce(apiKey!, model, baseUrl));

/**
 * One tiny real question (about $0.000002) that shows whether a key gives answers right now. A list of models or an
 * account page would also load with no credit left.
 */
async function answersOnce(apiKey: string, model: string, baseUrl: string) {
  try {
    const response = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
      // Hidden thinking counts toward the limit, so a very small one would come back empty.
      body: JSON.stringify(buildOpenAiBody(model, [{ role: "user", content: "Say ok" }], { maxOutputTokens: 200 })),
      signal: AbortSignal.timeout(5_000),
    });
    return hasText({ response, data: await response.json() });
  } catch {
    return false;
  }
}
