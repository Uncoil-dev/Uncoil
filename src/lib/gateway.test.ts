import { describe, expect, it } from "vitest";
import { forwardHeaders, gatewaySpan, upstreamUrl, usageFrom } from "./gateway";

describe("gateway", () => {
  it("forwards to the provider with the caller's key and without Uncoil's headers", () => {
    expect(upstreamUrl("anthropic", ["v1", "messages"], "?beta=true")).toBe("https://api.anthropic.com/v1/messages?beta=true");
    const out = forwardHeaders(new Headers({ "x-api-key": "sk-ant", "x-uncoil-key": "uncoil_sk_live_x", host: "uncoil.dev", "anthropic-version": "2023-06-01" }));
    expect(out.get("x-api-key")).toBe("sk-ant");
    expect(out.get("anthropic-version")).toBe("2023-06-01");
    expect(out.has("x-uncoil-key")).toBe(false);
    expect(out.has("host")).toBe(false);
  });

  it("reads tokens from plain JSON replies of both providers", () => {
    expect(usageFrom(JSON.stringify({ model: "claude-x", usage: { input_tokens: 12, output_tokens: 34 } }))).toEqual({ model: "claude-x", inputTokens: 12, outputTokens: 34 });
    expect(usageFrom(JSON.stringify({ model: "gpt-x", usage: { prompt_tokens: 5, completion_tokens: 7 } }))).toEqual({ model: "gpt-x", inputTokens: 5, outputTokens: 7 });
  });

  it("reads tokens from streamed replies", () => {
    const anthropic = [
      'event: message_start\ndata: {"type":"message_start","message":{"model":"claude-x","usage":{"input_tokens":20,"output_tokens":1}}}',
      'event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"text":"hi"}}',
      'event: message_delta\ndata: {"type":"message_delta","usage":{"output_tokens":42}}',
    ].join("\n\n");
    expect(usageFrom(anthropic)).toEqual({ model: "claude-x", inputTokens: 20, outputTokens: 42 });
    const openai = 'data: {"model":"gpt-x","choices":[]}\n\ndata: {"model":"gpt-x","usage":{"prompt_tokens":3,"completion_tokens":9}}\n\ndata: [DONE]\n';
    expect(usageFrom(openai)).toEqual({ model: "gpt-x", inputTokens: 3, outputTokens: 9 });
  });

  it("records a failed call as an error span named after the provider", () => {
    const span = gatewaySpan({ provider: "openai", path: "/v1/chat/completions", status: 429, requestBody: '{"model":"gpt-x"}', responseText: '{"error":"rate limited"}', startedAt: 0, latencyMs: 120.4, spanId: "s1", user: "kb" });
    expect(span).toMatchObject({ runId: "s1", spanType: "llm_call", modelId: "gpt-x", latencyMs: 120, errorType: "HTTP 429", endUserId: "kb", traceName: "openai /v1/chat/completions" });
  });
});
