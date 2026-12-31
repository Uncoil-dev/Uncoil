import { MAX_STREAM_CHARS } from "../cut";
import { currentTraceContext } from "../index";
import { wasAborted } from "../aborted";
import { errorField, observation, type IntegrationOptions } from "./observation";

type Value = Record<string, any>; // The AI SDK changes its result shapes between versions, so these are read defensively.

// AI SDK v6+ models report each count as an object ({ total, ... }); older versions report a number.
const countOf = (value: unknown) => (value && typeof value === "object" ? (value as Value).total : value);

// Cache and reasoning breakdowns go under input_token_details / output_token_details (the LangChain shape) so they reach
// span metadata without being added to the totals a second time: the AI SDK totals already include them. The exception is
// AI SDK v5 and older with Claude or Bedrock, where the input is a plain number that leaves cached tokens out.
const EXCLUDES_CACHED = /^(anthropic|vertex\.anthropic|bedrock|amazon-bedrock)\b/;
function usageOf(usage: Value = {}, provider: unknown, providerMetadata: Value = {}) {
  const nested = (value: unknown, key: string) => (value && typeof value === "object" ? (value as Value)[key] : undefined);
  const present = (details: Value) => Object.fromEntries(Object.entries(details).filter(([, count]) => typeof count === "number"));
  const { anthropic, bedrock } = providerMetadata;
  const input = present({
    cache_read: nested(usage.inputTokens, "cacheRead") ?? usage.cachedInputTokens ?? anthropic?.cacheReadInputTokens ?? bedrock?.usage?.cacheReadInputTokens,
    cache_write: nested(usage.inputTokens, "cacheWrite") ?? anthropic?.cacheCreationInputTokens ?? bedrock?.usage?.cacheWriteInputTokens,
  });
  const total = countOf(usage.inputTokens) ?? usage.promptTokens ?? 0;
  const apart = typeof usage.inputTokens !== "object" && EXCLUDES_CACHED.test(String(provider));
  const output = present({ reasoning: nested(usage.outputTokens, "reasoning") ?? usage.reasoningTokens });
  return {
    input_tokens: apart ? Number(total) + (input.cache_read ?? 0) + (input.cache_write ?? 0) : total,
    output_tokens: countOf(usage.outputTokens) ?? usage.completionTokens ?? 0,
    ...(Object.keys(input).length ? { input_token_details: input } : {}),
    ...(Object.keys(output).length ? { output_token_details: output } : {}),
  };
}

// Tool call names from a generate result: `content` parts in v5+, a `toolCalls` array in older versions.
function toolCallsOf(result: Value): string[] {
  const calls = Array.isArray(result.content)
    ? result.content.filter((part: Value) => part?.type === "tool-call")
    : Array.isArray(result.toolCalls) ? result.toolCalls : [];
  return calls.map((call: Value) => call?.toolName).filter((name: unknown): name is string => typeof name === "string");
}

// AI SDK v6+ reports the finish reason as { unified, raw }; older versions report a string. Record the unified string,
// and tag a reply cut off at the token limit the way the provider wrappers do.
function finishReasonOf(value: unknown): string | undefined {
  const reason = value && typeof value === "object" ? (value as Value).unified ?? (value as Value).raw : value;
  return typeof reason === "string" && reason ? reason : undefined;
}
function tagTruncated(obs: { data: { tags?: string[] } }, reason: string | undefined) {
  if (reason === "length" && !obs.data.tags?.includes("truncated")) obs.data.tags = [...(obs.data.tags ?? []), "truncated"];
}

/** Notes on the run that its streamed call failed. Someone stopping the answer is not a failure. */
function noteFailure(run: { error?: Error } | undefined, cause: unknown, params: any) {
  if (!run || wasAborted(params?.abortSignal)) return;
  // Providers also send their error as a plain object.
  run.error = cause instanceof Error ? cause : Object.assign(new Error(errorField(cause, "message") ?? String(cause)), { name: errorField(cause, "name") ?? "Error" });
}

function textOf(result: Value): string {
  if (typeof result.text === "string") return result.text;
  if (Array.isArray(result.content))
    return result.content.filter((part: Value) => part?.type === "text").map((part: Value) => part.text ?? "").join("");
  return "";
}

/**
 * A middleware type that `wrapLanguageModel` of AI SDK 5, 6 and 7 all accept, without installing `ai` here. Each version
 * has its own types for the call and its result, so those are left open. AI SDK 6 asks for `specificationVersion` "v3",
 * 7 takes any text and 5 has no such field.
 */
type AiSdkMiddleware = {
  readonly specificationVersion: "v3";
  wrapGenerate(options: { doGenerate: () => PromiseLike<any>; params: any; model?: any }): Promise<any>;
  wrapStream(options: { doStream: () => PromiseLike<any>; params: any; model?: any }): Promise<any>;
};

/**
 * One-line tracing for the Vercel AI SDK. Pass it to `wrapLanguageModel`:
 *
 *   const model = wrapLanguageModel({ model: openai("gpt-6-luna"), middleware: uncoilMiddleware() });
 *
 * Every `generateText`, `streamText` or `generateObject` call made with that model becomes an Uncoil step.
 */
export function uncoilMiddleware(options: IntegrationOptions = {}): AiSdkMiddleware {
  // Request headers (authorization, cookies, API keys) belong to the HTTP call, not the prompt, so they are never recorded.
  const start = (model: Value | undefined, params: unknown) => {
    const { headers: _headers, ...recorded } = (params && typeof params === "object" ? params : {}) as Value;
    return observation(model?.provider?.split?.(".")[0] ?? "vercel-ai", model?.modelId ?? "unknown", params && typeof params === "object" ? recorded : params, options);
  };
  return {
    specificationVersion: "v3",
    async wrapGenerate({ doGenerate, params, model }) {
      const obs = start(model, params);
      const run = currentTraceContext()?.brokenStream;
      try {
        const result = await doGenerate();
        if (result.usage) obs.usage(usageOf(result.usage, model?.provider, result.providerMetadata));
        const toolCalls = toolCallsOf(result);
        const finishReason = finishReasonOf(result.finishReason);
        obs.data.metadata = { ...obs.data.metadata, finishReason, ...(toolCalls.length ? { toolCalls } : {}) };
        tagTruncated(obs, finishReason);
        obs.finish(textOf(result));
        if (run) run.error = undefined;
        return result;
      } catch (error) {
        obs.finish(undefined, error);
        throw error;
      }
    },
    async wrapStream({ doStream, params, model }) {
      const obs = start(model, params);
      const run = currentTraceContext()?.brokenStream;
      let result: Value;
      try {
        result = await doStream();
      } catch (error) {
        noteFailure(run, error, params);
        obs.finish(undefined, error);
        throw error;
      }
      let text = "";
      let finishReason: string | undefined;
      let broken = false;
      const toolCalls: string[] = [];
      const record = () => {
        const metadata: Value = { ...obs.data.metadata };
        if (finishReason !== undefined) metadata.finishReason = finishReason;
        if (toolCalls.length) metadata.toolCalls = toolCalls;
        obs.data.metadata = metadata;
        tagTruncated(obs, finishReason);
      };
      const watcher = new TransformStream({
        transform(part: Value, controller) {
          if (part?.type === "text-delta") {
            obs.token();
            text = (text + (part.delta ?? part.textDelta ?? "")).slice(0, MAX_STREAM_CHARS);
          } else if (part?.type === "tool-call") {
            if (typeof part.toolName === "string") toolCalls.push(part.toolName);
          } else if (part?.type === "finish") {
            finishReason = finishReasonOf(part.finishReason);
            if (part.usage) obs.usage(usageOf(part.usage, model?.provider, part.providerMetadata));
          } else if (part?.type === "error") {
            broken = true;
            const error = part.error ?? new Error("Stream failed");
            noteFailure(run, error, params);
            record();
            obs.finish(text, error);
          }
          controller.enqueue(part);
        },
        flush() {
          if (run && !broken) run.error = undefined;
          record();
          obs.finish(text);
        },
        cancel() { record(); obs.finish(text, undefined, true); },
      } as Transformer & { cancel?: () => void });
      return { ...result, stream: result.stream.pipeThrough(watcher) };
    },
  };
}
