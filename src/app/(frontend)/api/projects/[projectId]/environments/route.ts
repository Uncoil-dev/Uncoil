import { NextRequest, NextResponse } from "next/server";
import { denyProjectAccess } from "@/lib/project-route-access";
import { listEnvironments } from "@/lib/tinybird-environments";

/** Environments the project has traces from, for the dashboard's environment switch. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const denied = await denyProjectAccess(request, projectId);
  if (denied) return denied;
  try {
    return NextResponse.json({ environments: await listEnvironments(projectId) });
  } catch (error) {
    console.error("Environment list failed:", error);
    return NextResponse.json({ environments: [], error: "Environments are temporarily unavailable." }, { status: 503 });
  }
}
