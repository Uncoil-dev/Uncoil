import { createHmac } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { isAuthenticated } from "@/lib/auth-server";
import { getAuthedConvexClient } from "@/lib/convex-server";
import { erasureProofText } from "@/lib/erasure-proof";
import { deleteRunAnalytics, findSubjectRuns, type ErasureSubject } from "@/lib/tinybird";

const BATCH = 10;

function sign(text: string) {
  const secret = process.env.UNCOIL_API_KEY_HASH_SECRET ?? process.env.TRACIFY_API_KEY_HASH_SECRET;
  return secret ? createHmac("sha256", secret).update(text).digest("hex") : null;
}

/** A keyed hash of the id, so the audit log can show the request was handled without the id being guessable from it. */
function subjectHash(projectId: string, subject: ErasureSubject) {
  return sign(`erase:${projectId}:${subject.kind}:${subject.value}`)?.slice(0, 16) ?? null;
}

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

  const hash = subjectHash(projectId, subject);
  if (!hash) return NextResponse.json({ error: "Deletion is not set up on this server." }, { status: 500 });

  // The dashboard copies go first and trace storage last, so a request that fails part way still finds the same
  // runs in trace storage when it is repeated, and finishes the job.
  const found = await findSubjectRuns(projectId, subject);
  try {
    for (let i = 0; i < Math.max(found.runIds.length, found.sessionIds.length); i += BATCH) {
      const batch = { projectId: id, runIds: found.runIds.slice(i, i + BATCH), sessionIds: found.sessionIds.slice(i, i + BATCH) };
      while ((await auth.convex.mutation(api.projectData.eraseRuns, batch)).hasMore);
    }
    await deleteRunAnalytics(projectId, found.runIds);
    const record = { projectId: id, kind: subject.kind, subjectHash: hash, runs: found.runIds.length, steps: found.steps };
    await auth.convex.mutation(api.projectData.recordErasure, { ...record, proof: sign(erasureProofText(record)) ?? undefined });
  } catch (error) {
    console.error("Erasure did not finish:", error);
    return NextResponse.json({ error: "The deletion did not finish. Run it again with the same id to delete the rest." }, { status: 503 });
  }
  return NextResponse.json({ ok: true, runs: found.runIds.length, steps: found.steps, reference: hash });
}
