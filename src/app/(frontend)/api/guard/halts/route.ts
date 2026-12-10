import { type NextRequest } from "next/server";
import { api } from "convex/_generated/api";
import { getConvexClient } from "@/lib/convex";
import { lookupProjectByKeyHash } from "@/lib/api-key-auth";
import { getWrongRegionApiKeyResponse, hashApiKey, isUncoilApiKey } from "@/lib/api-keys";

// Kill switch for the SDK's Spend Guard. GET is what guarded runs poll; POST turns a halt on, DELETE clears it.
const SCOPES = ["run", "agent", "project"] as const;
type Scope = (typeof SCOPES)[number];
const MAX_TARGET = 200;

function keyHash(request: NextRequest): string | Response {
  const header = request.headers.get("authorization");
  const apiKey = header?.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!isUncoilApiKey(apiKey)) return Response.json({ error: "Invalid API key" }, { status: 401 });
  return getWrongRegionApiKeyResponse(apiKey) ?? hashApiKey(apiKey);
}

const bounded = (value: unknown) => typeof value === "string" && value.length <= MAX_TARGET;

export async function GET(request: NextRequest) {
  const apiKeyHash = keyHash(request);
  if (apiKeyHash instanceof Response) return apiKeyHash;
  const params = request.nextUrl.searchParams;
  const runId = params.get("runId") ?? undefined;
  const agent = params.get("agent") ?? undefined;
  if ((runId !== undefined && !bounded(runId)) || (agent !== undefined && !bounded(agent))) {
    return Response.json({ error: "runId and agent must be at most 200 characters" }, { status: 422 });
  }
  // Convex keeps a query's result until its data changes, so expiry is checked on the cached key lookup first.
  if (!(await lookupProjectByKeyHash(apiKeyHash))) return Response.json({ error: "Invalid API key" }, { status: 401 });
  const result = await getConvexClient().query(api.guardHalts.check, { apiKeyHash, runId, agent });
  if (!result) return Response.json({ error: "Invalid API key" }, { status: 401 });
  const { halt, maxCostUsd } = result;
  return Response.json({ halted: halt !== null, maxCostUsd, ...(halt ? { scope: halt.scope, target: halt.target, reason: halt.reason } : {}) }, {
    headers: { "Cache-Control": "no-store" },
  });
}

async function readBody(request: NextRequest): Promise<{ scope: Scope; target?: string; reason?: string } | Response> {
  let body: unknown;
  try { body = await request.json(); } catch { return Response.json({ error: "Invalid JSON body" }, { status: 422 }); }
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return Response.json({ error: "Request body must be a JSON object" }, { status: 422 });
  }
  const { scope, target, reason } = body as Record<string, unknown>;
  if (!SCOPES.includes(scope as Scope)) return Response.json({ error: 'scope must be "run", "agent" or "project"' }, { status: 422 });
  if (scope !== "project" && !(bounded(target) && (target as string).trim())) {
    return Response.json({ error: "target is required for run and agent halts (at most 200 characters)" }, { status: 422 });
  }
  if (reason !== undefined && typeof reason !== "string") return Response.json({ error: "reason must be a string" }, { status: 422 });
  return { scope: scope as Scope, target: scope === "project" ? undefined : (target as string), reason: reason as string | undefined };
}

export async function POST(request: NextRequest) {
  const apiKeyHash = keyHash(request);
  if (apiKeyHash instanceof Response) return apiKeyHash;
  const body = await readBody(request);
  if (body instanceof Response) return body;
  const halt = await getConvexClient().mutation(api.guardHalts.set, { apiKeyHash, ...body });
  if (!halt) return Response.json({ error: "Invalid API key" }, { status: 401 });
  if ("upgradeRequired" in halt) {
    return Response.json(
      { error: "The remote kill switch is part of Pro and Team. Upgrade to turn it on: https://www.uncoil.dev/pricing", code: "upgrade_required", upgradeUrl: "https://www.uncoil.dev/pricing" },
      { status: 402 },
    );
  }
  return Response.json({ halted: true, ...halt });
}

export async function DELETE(request: NextRequest) {
  const apiKeyHash = keyHash(request);
  if (apiKeyHash instanceof Response) return apiKeyHash;
  const body = await readBody(request);
  if (body instanceof Response) return body;
  const result = await getConvexClient().mutation(api.guardHalts.clear, { apiKeyHash, scope: body.scope, target: body.target });
  if (!result) return Response.json({ error: "Invalid API key" }, { status: 401 });
  return Response.json({ halted: false, cleared: result.cleared });
}
