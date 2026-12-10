import { NextRequest } from "next/server";
import { privateJson } from "@/lib/private-json";
import { denyProjectAccess } from "@/lib/project-route-access";
import { codingAgentSummary } from "@/lib/coding-agents";

export async function GET(request: NextRequest, { params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const denied = await denyProjectAccess(request, projectId);
  if (denied) return denied;
  try {
    return privateJson(await codingAgentSummary(projectId, Number(request.nextUrl.searchParams.get("days"))));
  } catch (error) {
    console.error("Coding agent summary failed:", error);
    return privateJson({ error: "Coding agent data is temporarily unavailable. Try again in a moment." }, { status: 503 });
  }
}
