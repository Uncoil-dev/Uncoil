/** Shared OpenAI chat helpers for Ask AI and the Playground. Default is the light model with low reasoning. */
export const DEFAULT_OPENAI_MODEL = "gpt-5.6-luna";

/** gpt-5 and o-series models reason first: no custom temperature, and the token cap counts the hidden thinking. */
export function isReasoningModel(model: string) {
  return /^(gpt-5|gpt-6|o\d)/i.test(model);
}

/** gpt-6-luna replaces models that never reasoned, so it answers without reasoning: no hidden tokens to pay for or to use up a short limit. Other reasoning models get low, which every one of them accepts. */
export function reasoningEffort(model: string) {
  return /^(openai\/)?gpt-6-luna$/i.test(model) ? "none" : "low";
}

/** The field that caps the length of an answer; reasoning models use another name for it. */
export function answerLimit(model: string, maxOutputTokens: number): Record<string, number> {
  return isReasoningModel(model) ? { max_completion_tokens: maxOutputTokens } : { max_tokens: maxOutputTokens };
}

/** The temperature field, left out for reasoning models, which refuse the request when it is set. */
export function temperatureField(model: string, temperature: number): { temperature?: number } {
  return isReasoningModel(model) ? {} : { temperature };
}

export function buildOpenAiBody(model: string, messages: Array<{ role: "system" | "user"; content: string }>, options: { temperature?: number; maxOutputTokens: number }) {
  const body: Record<string, unknown> = { model, messages, ...answerLimit(model, options.maxOutputTokens) };
  if (isReasoningModel(model)) {
    body.max_completion_tokens = options.maxOutputTokens;
    body.reasoning_effort = reasoningEffort(model);
  } else {
    if (options.temperature !== undefined) body.temperature = options.temperature;
    // gpt-oss thinks before it answers and that thinking uses up the token limit. Low effort leaves room for the answer.
    if (/(^|\/)gpt-oss/i.test(model)) body.reasoning_effort = "low";
    // With thinking on, this one answers in a list of parts instead of text.
    if (/^mistral-small/i.test(model)) body.reasoning_effort = "none";
  }
  return body;
}

/** Which provider a stored key belongs to. */
export function providerForKey(key: string): "anthropic" | "openai" {
  return key.startsWith("sk-ant-") ? "anthropic" : "openai";
}
