import { after, NextRequest } from "next/server";
import { api } from "convex/_generated/api";
import type { FunctionReturnType } from "convex/server";
import { suggestedPricesAt } from "convex/modelPricing";
import { getConvexClient } from "@/lib/convex";
import { pausedKeyResponse } from "@/lib/api-key-auth";
import { getWrongRegionApiKeyResponse, hashApiKey, isUncoilApiKey } from "@/lib/api-keys";
import { apiKeyProjectCache, cachedProjectForKey } from "@/lib/ingest-cache";
import {
  GATEWAY_KEY_HEADER, GATEWAY_SESSION_HEADER, GATEWAY_USER_HEADER, clip, emptyUsage, forwardRequestHeaders,
  forwardResponseHeaders, gatewayCostUsd, isGatewayProvider, readEvent, readSse, upstreamUrl, withStreamUsage,
} from "@/lib/gateway";
import { POST as ingest } from "../../../ingest/route";

type Context = { params: Promise<{ provider: string; path: string[] }> };
type Project = FunctionReturnType<typeof api.projects.getProjectByApiKey>;

const MISSING_KEY_MESSAGE = `Missing Uncoil key. Send your project's API key in the '${GATEWAY_KEY_HEADER}' header; your provider key stays in its usual header and is passed through, never stored.`;

function ingestSpan(key: string, span: Record<string, unknown>) {
  return ingest(new NextRequest("http://gateway.internal/api/ingest", {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify(span),
  }));
}

async function handle(request: NextRequest, { params }: Context) {
  const { provider, path } = await params;
  if (!isGatewayProvider(provider)) return Response.json({ error: "Unknown provider. Use /api/gateway/openai or /api/gateway/anthropic." }, { status: 404 });
  const target = upstreamUrl(provider, path ?? [], new URL(request.url).search);
  if (!target) return Response.json({ error: "Unknown provider path." }, { status: 404 });

  const key = request.headers.get(GATEWAY_KEY_HEADER)?.trim() ?? "";
  if (!isUncoilApiKey(key)) return Response.json({ error: MISSING_KEY_MESSAGE }, { status: 401 });
  const wrongRegion = getWrongRegionApiKeyResponse(key);
  if (wrongRegion) return wrongRegion;
  const apiKeyHash = hashApiKey(key);
  const project = await cachedProjectForKey<Project>(apiKeyProjectCache, apiKeyHash, () =>
    getConvexClient().query(api.projects.getProjectByApiKey, { apiKeyHash }),
  );
  if (!project) return (await pausedKeyResponse(apiKeyHash)) ?? Response.json({ error: MISSING_KEY_MESSAGE }, { status: 401 });

  const hasBody = request.method !== "GET" && request.method !== "HEAD";
  let body = hasBody ? await request.text() : undefined;
  let requestJson: Record<string, unknown> | undefined;
  try {
    const parsed = body ? JSON.parse(body) : undefined;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      requestJson = withStreamUsage(provider, path, parsed);
      body = JSON.stringify(requestJson);
    }
  } catch {
    // Not JSON: forward the body untouched.
  }

  const started = Date.now();
  let upstream: Response;
  try {
    upstream = await fetch(target, { method: request.method, headers: forwardRequestHeaders(request.headers), body, signal: request.signal });
  } catch {
    return Response.json({ error: `Could not reach ${provider}. Try again.` }, { status: 502 });
  }
  const firstByteMs = Date.now() - started;
  const headers = forwardResponseHeaders(upstream.headers);
  if (!upstream.body || request.method !== "POST") return new Response(upstream.body, { status: upstream.status, headers });

  const [toClient, toTrace] = upstream.body.tee();
  const stream = (upstream.headers.get("content-type") ?? "").includes("text/event-stream");
  // The trace is written after the caller has its answer, and a tracing failure never touches the call itself.
  after(async () => {
    try {
      const raw = await new Response(toTrace).text();
      const latencyMs = Date.now() - started;
      const usage = emptyUsage(typeof requestJson?.model === "string" ? requestJson.model : "");
      let output = raw;
      if (stream) output = readSse(usage, raw).text || raw;
      else try { readEvent(usage, JSON.parse(raw)); } catch { /* a non-JSON reply has no usage */ }

      const ok = upstream.ok;
      const runId = crypto.randomUUID();
      const rootId = crypto.randomUUID();
      const traceName = `${provider} ${path.join("/")}`;
      const createdAt = new Date(started).toISOString();
      const common = {
        runId, createdAt, latencyMs, traceName, tags: ["gateway"],
        endUserId: request.headers.get(GATEWAY_USER_HEADER)?.slice(0, 200) ?? undefined,
        sessionId: request.headers.get(GATEWAY_SESSION_HEADER)?.slice(0, 200) ?? undefined,
      };
      await ingestSpan(key, {
        ...common,
        spanId: crypto.randomUUID(),
        parentSpanId: rootId,
        spanType: ok ? "llm_call" : "error",
        input: clip(body ?? ""),
        output: clip(output),
        modelId: usage.model,
        inputTokens: usage.inputTokens + usage.cacheReadTokens + usage.cacheWriteTokens,
        outputTokens: usage.outputTokens,
        costUsd: gatewayCostUsd(usage, project.modelPrices, suggestedPricesAt(started)),
        ...(stream ? { ttftMs: firstByteMs } : {}),
        ...(ok ? {} : { errorType: `http_${upstream.status}`, errorMessage: clip(raw).slice(0, 2_000) }),
        metadata: { gateway: provider, status: upstream.status, cacheReadTokens: usage.cacheReadTokens, cacheWriteTokens: usage.cacheWriteTokens, ...(usage.fast || usage.cacheWriteLongTokens ? { usage: { ...(usage.fast ? { speed: "fast" } : {}), cache_creation: { ephemeral_1h_input_tokens: usage.cacheWriteLongTokens ?? 0 } } } : {}) },
      });
      if (ok) await ingestSpan(key, { ...common, spanId: rootId, spanType: "run_end", input: traceName, output: usage.model || provider });
    } catch (error) {
      console.warn("Gateway call could not be traced:", error);
    }
  });
  return new Response(toClient, { status: upstream.status, headers });
}

export const GET = handle;
export const POST = handle;
