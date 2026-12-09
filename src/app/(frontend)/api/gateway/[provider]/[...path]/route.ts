import { after, NextRequest } from "next/server";
import { POST as ingest } from "../../../ingest/route";
import { forwardHeaders, gatewaySpan, isGatewayProvider, upstreamUrl } from "@/lib/gateway";
import { hashApiKey, isUncoilApiKey } from "@/lib/api-keys";
import { getConvexClient } from "@/lib/convex";
import { apiKeyProjectCache, cachedProjectForKey } from "@/lib/ingest-cache";
import { api } from "convex/_generated/api";

type Params = { params: Promise<{ provider: string; path: string[] }> };

const KEY_HELP = "Send your Uncoil API key in the 'x-uncoil-key' header. Your provider key goes in its usual header and is passed straight through.";

/** Records the call through the normal ingest route, so keys, plan limits and redaction all apply. */
async function record(origin: string, uncoilKey: string, span: ReturnType<typeof gatewaySpan>) {
  try {
    const res = await ingest(
      new NextRequest(`${origin}/api/ingest`, {
        method: "POST",
        headers: { authorization: `Bearer ${uncoilKey}`, "content-type": "application/json" },
        body: JSON.stringify(span),
      }),
    );
    if (!res.ok) console.warn("Gateway call was forwarded but not recorded:", res.status);
  } catch (error) {
    console.warn("Gateway call was forwarded but not recorded:", error);
  }
}

async function handle(request: NextRequest, { params }: Params) {
  const { provider, path } = await params;
  if (!isGatewayProvider(provider)) {
    return Response.json({ error: `Unknown provider '${provider}'. Use anthropic or openai.` }, { status: 404 });
  }
  const uncoilKey = request.headers.get("x-uncoil-key")?.trim() ?? "";
  if (!isUncoilApiKey(uncoilKey)) return Response.json({ error: KEY_HELP }, { status: 401 });
  // Only a live Uncoil key may use the gateway, so it is never an open relay.
  const apiKeyHash = hashApiKey(uncoilKey);
  const project = await cachedProjectForKey(apiKeyProjectCache, apiKeyHash, () => getConvexClient().query(api.projects.getProjectByApiKey, { apiKeyHash })).catch(() => null);
  if (!project) return Response.json({ error: `That Uncoil key was not found. ${KEY_HELP}` }, { status: 401 });

  const requestBody = request.method === "GET" || request.method === "HEAD" ? "" : await request.text();
  const startedAt = Date.now();
  let upstream: Response;
  try {
    upstream = await fetch(upstreamUrl(provider, path, request.nextUrl.search), {
      method: request.method,
      headers: forwardHeaders(request.headers),
      body: requestBody || undefined,
    });
  } catch {
    return Response.json({ error: `Could not reach ${provider}. Try again.` }, { status: 502 });
  }

  // One copy of the reply goes back to the caller as it arrives; the other is read to record the call.
  const [toCaller, toRecord] = upstream.body ? upstream.body.tee() : [null, null];
  const span = { provider, path: `/${path.join("/")}`, status: upstream.status, requestBody, startedAt, runId: request.headers.get("x-uncoil-run-id"), user: request.headers.get("x-uncoil-user"), spanId: crypto.randomUUID() };
  const origin = request.nextUrl.origin;
  after(async () => {
    const responseText = toRecord ? await new Response(toRecord).text() : "";
    await record(origin, uncoilKey, gatewaySpan({ ...span, responseText, latencyMs: Date.now() - startedAt }));
  });

  const headers = new Headers(upstream.headers);
  headers.delete("content-encoding");
  headers.delete("content-length");
  return new Response(toCaller, { status: upstream.status, headers });
}

export const GET = handle;
export const POST = handle;
