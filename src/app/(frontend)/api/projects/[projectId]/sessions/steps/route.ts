import { NextRequest } from "next/server";
import { privateJson } from "@/lib/private-json";
import { reportHandledError } from "@/lib/crash-report";
import { denyProjectAccess } from "@/lib/project-route-access";
import { SESSION_STRIP_MAX_SESSIONS, sessionStepStrips } from "@/lib/tinybird";

/** The latest steps (kind and failed or not) of the sessions named by repeated `id` parameters, for the strips in the Sessions list. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const denied = await denyProjectAccess(request, projectId);
  if (denied) return denied;

  const ids = request.nextUrl.searchParams.getAll("id").filter(Boolean).slice(0, SESSION_STRIP_MAX_SESSIONS);
  try {
    return privateJson({ strips: await sessionStepStrips(projectId, ids) });
  } catch (error) {
    await reportHandledError("GET /api/projects/[projectId]/sessions/steps", error);
    return privateJson({ error: "Steps are temporarily unavailable. Try again in a moment." }, { status: 503 });
  }
}
