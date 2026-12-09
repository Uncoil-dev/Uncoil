import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { isAuthenticated } from "@/lib/auth-server";
import { getAuthedConvexClient } from "@/lib/convex-server";
import { deleteRunAnalytics, findSubjectRuns, type ErasureSubject } from "@/lib/tinybird";

const BATCH = 100;

function subjectFrom(kind: unknown, value: unknown): ErasureSubject | null {
  if (kind !== "endUser" && kind !== "session") return null;
  if (typeof value !== "string" || !value.trim() || value.length > 256) return null;
  return { kind, value: value.trim() };
}

/** Admins only: Convex refuses the project record to anyone else. */
async function adminClient(projectId: string) {
  if (!(await isAuthenticated())) return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  const convex = await getAuthedConvexClient();
  try {
    await convex.query(api.projectData.exportProject, { projectId: projectId as Id<"projects"> });
  } catch {
    return { error: NextResponse.json({ error: "Only project admins can delete someone's data." }, { status: 403 }) };
  }
  return { convex };
}

/** How many runs and steps a deletion would remove, shown before anyone confirms it. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const subject = subjectFrom(request.nextUrl.searchParams.get("kind"), request.nextUrl.searchParams.get("value"));
  if (!subject) return NextResponse.json({ error: "Pick end user or session and enter its id." }, { status: 400 });
  const auth = await adminClient(projectId);
  if (auth.error) return auth.error;
  const found = await findSubjectRuns(projectId, subject);
  return NextResponse.json({ runs: found.runIds.length, sessions: found.sessionIds.length, steps: found.steps });
}

/**
 * Permanently deletes every run one end user or one session appears in, from trace storage and the dashboard,
 * then records the request in the audit log. Needs the id typed twice and the word DELETE.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const body = (await request.json().catch(() => null)) as { kind?: unknown; value?: unknown; confirmValue?: unknown; confirmationWord?: unknown } | null;
  const subject = subjectFrom(body?.kind, body?.value);
  if (!subject) return NextResponse.json({ error: "Pick end user or session and enter its id." }, { status: 400 });
  if (body?.confirmValue !== body?.value || body?.confirmationWord !== "DELETE") {
    return NextResponse.json({ error: "The id or the word DELETE does not match." }, { status: 400 });
  }
  const auth = await adminClient(projectId);
  if (auth.error) return auth.error;
  const id = projectId as Id<"projects">;

  const found = await findSubjectRuns(projectId, subject);
  try {
    await deleteRunAnalytics(projectId, found.runIds);
  } catch (error) {
    console.error("Erasure in trace storage failed:", error);
    return NextResponse.json({ error: "Trace storage could not be cleared, so nothing was deleted. Try again in a moment." }, { status: 503 });
  }
  const subjectHash = createHash("sha256").update(`${projectId}:${subject.kind}:${subject.value}`).digest("hex").slice(0, 16);
  const batches = Math.max(1, Math.ceil(Math.max(found.runIds.length, found.sessionIds.length) / BATCH));
  for (let i = 0; i < batches; i++) {
    const last = i === batches - 1;
    await auth.convex.mutation(api.projectData.eraseRuns, {
      projectId: id,
      runIds: found.runIds.slice(i * BATCH, (i + 1) * BATCH),
      sessionIds: found.sessionIds.slice(i * BATCH, (i + 1) * BATCH),
      audit: last ? { kind: subject.kind, subjectHash, runs: found.runIds.length, steps: found.steps } : undefined,
    });
  }
  return NextResponse.json({ ok: true, runs: found.runIds.length, steps: found.steps, reference: subjectHash });
}
