import { type NextRequest } from "next/server";
import { api } from "convex/_generated/api";
import { getConvexClient } from "@/lib/convex";
import { getWrongRegionApiKeyResponse, hashApiKey, isUncoilApiKey } from "@/lib/api-keys";

// Project-wide cost cap per run for the SDK's Spend Guard. Guarded runs read it from the kill switch check (/api/guard/halts).
// PUT {"maxCostUsd": 5} sets it, PUT {"maxCostUsd": null} removes it.
export async function PUT(request: NextRequest) {
  const header = request.headers.get("authorization");
  const apiKey = header?.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!isUncoilApiKey(apiKey)) return Response.json({ error: "Invalid API key" }, { status: 401 });
  const wrongRegion = getWrongRegionApiKeyResponse(apiKey);
  if (wrongRegion) return wrongRegion;
  let body: unknown;
  try { body = await request.json(); } catch { return Response.json({ error: "Invalid JSON body" }, { status: 422 }); }
  const value = typeof body === "object" && body !== null && !Array.isArray(body) ? (body as Record<string, unknown>).maxCostUsd : undefined;
  const valid = value === null || (typeof value === "number" && Number.isFinite(value) && value > 0 && value <= 1_000_000);
  if (!valid) return Response.json({ error: "maxCostUsd must be a number above 0, or null to remove the cap" }, { status: 422 });
  const result = await getConvexClient().mutation(api.guardHalts.setCap, { apiKeyHash: hashApiKey(apiKey), maxCostUsd: value as number | null });
  if (!result) return Response.json({ error: "Invalid API key" }, { status: 401 });
  if ("upgradeRequired" in result) {
    return Response.json(
      { error: "A project cost cap is part of Pro and Team. Upgrade to turn it on: https://www.uncoil.dev/pricing", code: "upgrade_required", upgradeUrl: "https://www.uncoil.dev/pricing" },
      { status: 402 },
    );
  }
  return Response.json(result);
}
