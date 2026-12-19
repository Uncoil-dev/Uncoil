import { NextRequest } from "next/server";
import { parseChangeWindow } from "@/lib/cost-change";
import { explainProjectChange } from "@/lib/cost-change-data";
import { privateJson } from "@/lib/private-json";
import { denyProjectAccess } from "@/lib/project-route-access";

/** Why cost per run or run time moved between the requested window and the equally long window before it. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const denied = await denyProjectAccess(request, projectId);
  if (denied) return denied;
  const window = parseChangeWindow(request.nextUrl.searchParams.get("from"), request.nextUrl.searchParams.get("to"));
  if (!window) return privateJson({ error: "Pick a window between 1 hour and 31 days." }, { status: 400 });
  try {
    return privateJson(await explainProjectChange(projectId, window.fromMs, window.toMs));
  } catch (error) {
    console.error("Cost change explanation failed:", error);
    return privateJson({ error: "The cost change check is temporarily unavailable." }, { status: 503 });
  }
}
