import { isAuthenticated } from "@/lib/auth-server";
import { privateJson } from "@/lib/private-json";
import { NextRequest } from "next/server";

import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { getAuthedConvexClient } from "@/lib/convex-server";
import { peekRateLimit } from "@/lib/redis-cache";
import { ingestLimitPerMinute } from "@/lib/plan-limits";
import { readDayUsage, readMonthUsage } from "@/lib/plan-limits-server";

const PAID_INGEST_LIMIT_PER_MINUTE = Number(process.env.UNCOIL_INGEST_LIMIT_PER_MINUTE ?? 6_000);

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ projectId: string }> },
) {
  if (!(await isAuthenticated())) {
    return privateJson({ error: "Unauthorized" }, { status: 401 });
  }

  const { projectId } = await params;
  const convex = await getAuthedConvexClient();

  try {
    const project = await convex.query(api.projects.getProjectById, {
      projectId: projectId as Id<"projects">,
    });
    if (!project) {
      return privateJson({ error: "Project not found" }, { status: 404 });
    }

    // Same limit the ingest routes enforce: Free projects get a lower per-minute cap than paid ones.
    const quota = await peekRateLimit(`ingest:${projectId}`, ingestLimitPerMinute(project.planTier, PAID_INGEST_LIMIT_PER_MINUTE));
    return privateJson({ ...quota, windowSeconds: 60, available: true, day: await readDayUsage(project), monthSpans: await readMonthUsage(project) });
  } catch (error) {
    console.error("Failed to read ingest quota:", error);
    return privateJson({
      used: 0,
      limit: PAID_INGEST_LIMIT_PER_MINUTE,
      remaining: PAID_INGEST_LIMIT_PER_MINUTE,
      resetSeconds: 0,
      windowSeconds: 60,
      available: false,
      day: null,
      monthSpans: null,
    });
  }
}
