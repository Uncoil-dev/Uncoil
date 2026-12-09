import { NextRequest } from "next/server";
import { privateJson } from "@/lib/private-json";
import { denyProjectAccess } from "@/lib/project-route-access";
import { costDoctor } from "@/lib/cost-doctor-data";

const WEEK_MS = 7 * 24 * 60 * 60_000;

/** The last seven days of model calls, ranked into cost fixes. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const denied = await denyProjectAccess(request, projectId);
  if (denied) return denied;
  try {
    const to = Date.now();
    return privateJson(await costDoctor(projectId, to - WEEK_MS, to));
  } catch (error) {
    console.error("Cost doctor failed:", error);
    return privateJson({ error: "Cost fixes are temporarily unavailable." }, { status: 503 });
  }
}
