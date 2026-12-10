import { type NextRequest } from "next/server";
import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { lookupProjectByKeyHash } from "@/lib/api-key-auth";
import { getConvexClient } from "@/lib/convex";
import { getWrongRegionApiKeyResponse, hashApiKey, isUncoilApiKey } from "@/lib/api-keys";

// Run and end-user ids become part of a counter key, so they are bounded.
const MAX_RUN_ID_LENGTH = 200;
const MAX_END_USER_ID_LENGTH = 200;

export async function POST(request: NextRequest) {
  const authHeader = request.headers.get("authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    return Response.json({ error: "Invalid API key" }, { status: 401 });
  }

  const apiKey = authHeader.slice(7).trim();
  if (!isUncoilApiKey(apiKey)) {
    return Response.json({ error: "Invalid API key" }, { status: 401 });
  }
  const wrongRegion = getWrongRegionApiKeyResponse(apiKey);
  if (wrongRegion) return wrongRegion;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 422 });
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return Response.json({ error: "Request body must be a JSON object" }, { status: 422 });
  }

  const { runId, incrementUsd, endUserId } = body as { runId?: string; incrementUsd?: number; endUserId?: unknown };

  if (typeof runId !== "string" || !runId || runId.length > MAX_RUN_ID_LENGTH) {
    return Response.json({ error: "runId is required" }, { status: 422 });
  }
  if (typeof incrementUsd !== "number" || !Number.isFinite(incrementUsd) || incrementUsd < 0) {
    return Response.json({ error: "incrementUsd must be a non-negative number" }, { status: 422 });
  }
  if (
    endUserId !== undefined &&
    (typeof endUserId !== "string" || !endUserId || endUserId.length > MAX_END_USER_ID_LENGTH)
  ) {
    return Response.json({ error: "endUserId must be a non-empty string of at most 200 characters" }, { status: 422 });
  }

  const convex = getConvexClient();
  const apiKeyHash = hashApiKey(apiKey);
  const project = await lookupProjectByKeyHash(apiKeyHash);

  if (!project) {
    return Response.json({ error: "Invalid API key" }, { status: 401 });
  }

  const projectDocId = project._id as Id<"projects">;

  const policy = await convex.query(api.projects.getRuntimePolicyByApiKey, { apiKeyHash });

  if (!policy) {
    // No policy configured — allow everything
    return Response.json({ allowed: true, reason: "no_policy" });
  }

  const today = new Date().toISOString().slice(0, 10);

  // Check the per-end-user daily ceiling first, so a capped user's refused calls never add to the
  // run or project-day counters. The counter lives in Convex, so it holds across servers.
  if (typeof endUserId === "string" && policy.maxCostPerUserPerDay !== undefined && policy.maxCostPerUserPerDay !== null) {
    const result = await convex.mutation(api.costCounters.checkAndIncrementCost, {
      serverSecret: process.env.EVALUATION_INTERNAL_SECRET ?? "",
      projectId: projectDocId,
      period: `user:${endUserId}:day:${today}`,
      incrementUsd,
      maxCost: policy.maxCostPerUserPerDay,
    });

    if (!result.allowed) {
      return Response.json({
        allowed: false,
        reason: "maxCostPerUserPerDay",
        currentCost: result.currentCost,
        ceiling: policy.maxCostPerUserPerDay,
      });
    }
  }

  // Check per-run ceiling
  if (policy.maxCostPerRun !== undefined && policy.maxCostPerRun !== null) {
    const runPeriod = `run:${runId}`;
    const result = await convex.mutation(api.costCounters.checkAndIncrementCost, {
      serverSecret: process.env.EVALUATION_INTERNAL_SECRET ?? "",
      projectId: projectDocId,
      period: runPeriod,
      incrementUsd,
      maxCost: policy.maxCostPerRun,
    });

    if (!result.allowed) {
      return Response.json({
        allowed: false,
        reason: "maxCostPerRun",
        currentCost: result.currentCost,
        ceiling: policy.maxCostPerRun,
      });
    }
  }

  // Check per-day ceiling
  if (policy.maxCostPerDay !== undefined && policy.maxCostPerDay !== null) {
    const dayPeriod = `day:${today}`;
    const result = await convex.mutation(api.costCounters.checkAndIncrementCost, {
      serverSecret: process.env.EVALUATION_INTERNAL_SECRET ?? "",
      projectId: projectDocId,
      period: dayPeriod,
      incrementUsd,
      maxCost: policy.maxCostPerDay,
    });

    if (!result.allowed) {
      return Response.json({
        allowed: false,
        reason: "maxCostPerDay",
        currentCost: result.currentCost,
        ceiling: policy.maxCostPerDay,
      });
    }
  }

  return Response.json({ allowed: true });
}
