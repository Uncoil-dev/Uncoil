import { type NextRequest, NextResponse } from "next/server";

import { getWrongRegionApiKeyResponse, hashApiKey, isUncoilApiKey } from "@/lib/api-keys";
import { lookupProjectByKeyHash } from "@/lib/api-key-auth";
import { overLimit, requestIp } from "@/lib/cli-login";
import { reportHandledError } from "@/lib/crash-report";
import { newestAgentRun } from "@/lib/newest-agent-run";
import { scopeAllows } from "../../../../../../convex/apiKeyAccess.ts";

export const dynamic = "force-dynamic";

/**
 * Tells the SDK which project a key belongs to, so `doctor` can say where traces will land and when the key last sent data.
 * With `?agentRun=1` it adds the newest run from the project's own agent (null when there is none), which is what proves a
 * setup works. The field is left out when it cannot be read, so the caller never takes an error for a missing run.
 */
export async function GET(request: NextRequest) {
  const header = request.headers.get("authorization");
  const apiKey = header?.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!isUncoilApiKey(apiKey)) return NextResponse.json({ error: "Invalid API key" }, { status: 401 });
  const wrongRegion = getWrongRegionApiKeyResponse(apiKey);
  if (wrongRegion) return wrongRegion;
  if (await overLimit(`sdk-whoami:${requestIp(request)}`, 30, 60)) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429, headers: { "Retry-After": "60" } });
  }
  const project = await lookupProjectByKeyHash(hashApiKey(apiKey));
  if (!project) return NextResponse.json({ error: "Invalid API key" }, { status: 401 });
  const body = { projectId: String(project._id), projectName: project.name, planTier: project.planTier, lastUsedAt: project.apiKeyLastUsedAt ?? null };
  const headers = { "Cache-Control": "no-store" };
  if (new URL(request.url).searchParams.get("agentRun") !== "1") return NextResponse.json(body, { headers });
  try {
    const run = await newestAgentRun(String(project._id));
    // A send-only key may learn that its agent's run arrived, but not what the run is called.
    const agentRun = run && !scopeAllows(project.apiKeyScope, "read") ? { ...run, name: "" } : run;
    return NextResponse.json({ ...body, agentRun }, { headers });
  } catch (error) {
    await reportHandledError("GET /api/sdk/whoami", error);
    return NextResponse.json(body, { headers });
  }
}
