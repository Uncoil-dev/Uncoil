import { MAX_STREAM_CHARS } from "../cut";
import { UncoilError, defaultClient } from "../index";
import { observation, type Observation, type IntegrationOptions } from "./observation";

type Value = Record<string, any>; // Response objects vary between @google/genai versions, so they are read defensively.

const parts = (response: Value): Value[] => (Array.isArray(response?.candidates?.[0]?.content?.parts) ? response.candidates[0].content.parts : []);

// Read the parts directly: the response's `text` getter logs a warning whenever the reply also holds a function call.
const textOf = (response: Value) => parts(response).filter((part) => typeof part?.text === "string" && !part.thought).map((part) => part.text).join("");

/** Gemini counts reasoning tokens apart from candidate tokens, but bills both as output, so they are added together here. */
function record(obs: Observation, response: Value) {
  const usage = response?.usageMetadata;
  if (usage) {
    obs.usage(
      { input_tokens: usage.promptTokenCount ?? 0, output_tokens: (usage.candidatesTokenCount ?? 0) + (usage.thoughtsTokenCount ?? 0), ...usage },
      response.modelVersion ?? obs.data.modelId,
    );
  }
  const calls = parts(response).filter((part) => part?.functionCall).map((part) => ({
    id: part.functionCall.id,
    name: part.functionCall.name,
    arguments: JSON.stringify(part.functionCall.args ?? {}).slice(0, MAX_STREAM_CHARS),
  }));
  const finishReason = response?.candidates?.[0]?.finishReason;
  const metadata: Value = { ...obs.data.metadata };
  if (calls.length) metadata.toolCalls = [...(metadata.toolCalls ?? []), ...calls];
  if (finishReason) metadata.finishReason = finishReason;
  obs.data.metadata = metadata;
  if (finishReason === "MAX_TOKENS" && !obs.data.tags?.includes("truncated")) obs.data.tags = [...(obs.data.tags ?? []), "truncated"];
}

const inputOf = (params: Value) =>
  params.config?.systemInstruction
    ? { systemInstruction: params.config.systemInstruction, contents: params.contents }
    : params.contents ?? "";

function generate(call: (params: Value) => Promise<Value>, params: Value = {}, options: IntegrationOptions) {
  const obs = observation("google", params.model ?? "", inputOf(params), options);
  return call(params).then(
    (response) => {
      record(obs, response);
      obs.finish(textOf(response));
      return response;
    },
    (error) => {
      obs.finish(undefined, error);
      throw error;
    },
  );
}

async function generateStream(call: (params: Value) => Promise<AsyncIterable<Value>>, params: Value = {}, options: IntegrationOptions) {
  const obs = observation("google", params.model ?? "", inputOf(params), options);
  let stream: AsyncIterable<Value>;
  try {
    stream = await call(params);
  } catch (error) {
    obs.finish(undefined, error);
    throw error;
  }
  return (async function* () {
    let text = "";
    let complete = false;
    try {
      for await (const chunk of stream) {
        const delta = textOf(chunk);
        if (delta) { obs.token(); text = (text + delta).slice(0, MAX_STREAM_CHARS); }
        record(obs, chunk);
        yield chunk;
      }
      complete = true;
    } catch (error) {
      obs.finish(text, error);
      throw error;
    } finally {
      obs.finish(text, undefined, !complete);
    }
  })();
}

/** Chats keep their own reference to the unwrapped models, so their calls never pass through the wrapper. */
function warnAboutChats(options: IntegrationOptions) {
  try {
    (options.client ?? defaultClient()).report(new UncoilError("gemini_chat_not_recorded", "Calls through ai.chats of a wrapped Gemini client are not recorded.",
      'Use ai.models.generateContent, or put chat.sendMessage in span("gemini", fn, { type: "llm" }) and set model, inputTokens and outputTokens.'));
  } catch { /* a warning must never break the app */ }
}

/**
 * One-line tracing for the Google Gen AI SDK (`@google/genai`). Wrap the client once:
 *
 *   const ai = wrapGoogleGenAI(new GoogleGenAI({ apiKey }));
 *
 * `ai.models.generateContent` and `ai.models.generateContentStream` then record model, input, output, latency,
 * tokens (reasoning tokens count as output), tool calls and errors. Results, streams and errors are returned unchanged.
 * Calls through `ai.chats` are not recorded, and a warning says so.
 */
export function wrapGoogleGenAI<T extends object>(client: T, options: IntegrationOptions = {}): T {
  const models = (client as Value).models;
  if (!models || typeof models !== "object") return client;
  const traced = new Proxy(models, {
    get(target, key) {
      const value = Reflect.get(target, key, target);
      if (key === "generateContent" && typeof value === "function")
        return (params: Value, ...rest: unknown[]) => generate((p) => value.call(target, p, ...rest), params, options);
      if (key === "generateContentStream" && typeof value === "function")
        return (params: Value, ...rest: unknown[]) => generateStream((p) => value.call(target, p, ...rest), params, options);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  return new Proxy(client, {
    get: (target, key) => {
      if (key === "models") return traced;
      const value = Reflect.get(target, key, target);
      if (key === "chats" && value) warnAboutChats(options);
      return value;
    },
  });
}
