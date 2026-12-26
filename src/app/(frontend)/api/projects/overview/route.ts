import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { isAuthenticated } from "@/lib/auth-server";
import { getAuthedConvexClient } from "@/lib/convex-server";
import { reportHandledError } from "@/lib/crash-report";
import { parseRange, type ProjectsOverview } from "@/lib/projects-overview";
import { readProjectsOverview } from "@/lib/projects-overview-data";
import { getJsonCache, isFreshCache, setJsonCache } from "@/lib/redis-cache";
import { activityTimeZone } from "@/lib/tinybird";

const FRESH_MS = 30_000;
const ROUTE = "GET /api/projects/overview";

/** The numbers of every project in the viewer's workspace, for the All projects page and the project menu. */
export async function GET(request: NextRequest) {
  if (!(await isAuthenticated())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const search = request.nextUrl.searchParams;
  const range = parseRange(search.get("range"));
  if (search.get("range") && !range) return NextResponse.json({ error: "Invalid query parameter: range." }, { status: 400 });
  const timeZone = activityTimeZone(search.get("tz"));
  try {
    const convex = await getAuthedConvexClient();
    // The list comes from the viewer's own session, never from the address.
    const projects = await convex.query(api.projects.getProjectsByUserOrOrg, {});
    const ids = projects.map((project) => project._id).sort();
    // Redis has no access check of its own: the key holds exactly the projects this viewer was just allowed to see.
    const key = `analytics:overview:${createHash("sha256").update(ids.join()).digest("hex")}:${range ?? "auto"}:${timeZone}`;
    const kept = await getJsonCache<ProjectsOverview & { meta: { updatedAt: number } }>(key);
    if (kept && isFreshCache(kept, FRESH_MS)) return NextResponse.json(kept);
    const overview = await readProjectsOverview(projects, range, timeZone, async (projectId) => {
      try {
        return await convex.query(api.errorGroups.listResolved, { projectId: projectId as Id<"projects"> });
      } catch (error) {
        await reportHandledError(`${ROUTE} resolutions`, error);
        return {};
      }
    });
    const answer = { ...overview, meta: { updatedAt: Date.now() } };
    await setJsonCache(key, answer, 60);
    return NextResponse.json(answer);
  } catch (error) {
    await reportHandledError(ROUTE, error);
    return NextResponse.json({ error: "Could not load the numbers. Try again in a moment." }, { status: 503 });
  }
}
