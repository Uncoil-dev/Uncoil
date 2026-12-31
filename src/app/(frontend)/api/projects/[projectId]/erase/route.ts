import { createHmac } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { isAuthenticated } from "@/lib/auth-server";
import { getAuthedConvexClient } from "@/lib/convex-server";
import { erasureProofText } from "@/lib/erasure-proof";
import { deleteKeys } from "@/lib/redis-cache";
import { spansKey, STATS_DAYS, statsKey } from "@/lib/run-cache-keys";
import { deleteRunAnalytics, findSubjectErrorGroups, findSubjectRuns, type ErasureSubject } from "@/lib/tinybird";

// A person with thousands of runs is deleted a few runs at a time.
export const maxDuration = 300;
const BATCH = 10;
const GROUP_BATCH = 100;
const MAX_IDS = 100;
const MAX_RUN_ID = 1024;
const PICK = `Pick end user or session and enter up to ${MAX_IDS} ids, one per line.`;

/** Tries a step three times. Once the runs are gone from trace storage, a repeated request can no longer find them. */
async function persist(step: () => Promise<unknown>) {
  for (let left = 2; ; left--) {
    try {
      return await step();
    } catch (error) {
      if (!left) throw error;
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
  }
}

function sign(text: string) {
  const secret = process.env.UNCOIL_API_KEY_HASH_SECRET;
  return secret ? createHmac("sha256", secret).update(text).digest("hex") : null;
}

/** A keyed hash of the id, so the audit log can show the request was handled without the id being guessable from it. */
function subjectHash(projectId: string, kind: string, value: string) {
  return sign(`erase:${projectId}:${kind}:${value}`)?.slice(0, 16) ?? null;
}

function subjectFrom(kind: unknown, values: unknown): ErasureSubject | null {
  // One run at a time, from its own page. Its id is used exactly as stored: trimmed, it could name another run.
  if (kind === "run") {
    const [id] = Array.isArray(values) && values.length === 1 ? values : [];
    return typeof id === "string" && id && id.length <= MAX_RUN_ID ? { kind, values: [id] } : null;
  }
  if (kind !== "endUser" && kind !== "session") return null;
  if (!Array.isArray(values) || values.some((value) => typeof value !== "string" || !value.trim() || value.length > 256)) return null;
  const ids = [...new Set((values as string[]).map((value) => value.trim()))];
  return ids.length && ids.length <= MAX_IDS ? { kind, values: ids } : null;
}

/** Admins only: Convex refuses the project record to anyone else. */
async function adminClient(projectId: string) {
  if (!(await isAuthenticated())) return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  const convex = await getAuthedConvexClient();
  try {
    await convex.query(api.projectData.exportProject, { projectId: projectId as Id<"projects"> });
  } catch {
    return { error: NextResponse.json({ error: "Only project admins can delete data." }, { status: 403 }) };
  }
  return { convex };
}

type Client = Awaited<ReturnType<typeof getAuthedConvexClient>>;

/** What a deletion would remove. Feedback counts only when it sits on a run that is not deleted anyway. */
async function look(convex: Client, projectId: Id<"projects">, subject: ErasureSubject) {
  const found = await findSubjectRuns(projectId, subject);
  const records: { feedback: string[]; more: boolean; other: number }[] = [];
  for (let i = 0; subject.kind === "endUser" && i < subject.values.length; i += BATCH) {
    records.push(...await Promise.all(subject.values.slice(i, i + BATCH).map((endUserId) => convex.query(api.projectData.personRecords, { projectId, endUserId }))));
  }
  const going = new Set(found.runs.map((run) => run.runId));
  const people = subject.values.map((value, i) => {
    const runs = found.runs.filter((run) => run.subjects.includes(value));
    return { value, runs: runs.length, steps: runs.reduce((sum, run) => sum + run.steps, 0), feedback: records[i]?.feedback.filter((runId) => !going.has(runId)).length ?? 0, other: records[i]?.other ?? 0 };
  });
  const total = (field: "feedback" | "other") => people.reduce((sum, person) => sum + person[field], 0);
  return {
    ...found, people, steps: found.runs.reduce((sum, run) => sum + run.steps, 0), recent: found.runs.filter((run) => run.recent).length,
    feedback: total("feedback"), moreFeedback: records.some((record) => record.more), other: total("other"),
  };
}

type Body = { kind?: unknown; values?: unknown; preview?: unknown; confirmValue?: unknown; confirmRuns?: unknown; confirmationWord?: unknown };

/**
 * Permanently deletes one run, or every run the listed end users or sessions appear in, from trace storage and the dashboard,
 * then records each request in the audit log. With `preview` it only counts, and says which ids were not found. The ids
 * travel in the body, never in the address, so they stay out of access logs. Deleting needs the word DELETE and the id
 * typed twice, or for a list the number of runs the preview showed: if that number is no longer right, nothing is deleted.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const body = (await request.json().catch(() => null)) as Body | null;
  const subject = subjectFrom(body?.kind, body?.values);
  if (!subject) return NextResponse.json({ error: PICK }, { status: 400 });
  const several = subject.values.length > 1;
  if (body?.preview !== true && (body?.confirmationWord !== "DELETE" || (several ? typeof body.confirmRuns !== "number" : body.confirmValue !== subject.values[0]))) {
    return NextResponse.json({ error: `The ${several ? "number of runs" : "id"} or the word DELETE does not match.` }, { status: 400 });
  }
  const auth = await adminClient(projectId);
  if (auth.error) return auth.error;
  const { convex } = auth;
  const id = projectId as Id<"projects">;
  const found = await look(convex, id, subject);
  const counts = { runs: found.runs.length, steps: found.steps, sessions: found.sessionIds.length, feedback: found.feedback, other: found.other };
  if (body.preview === true) return NextResponse.json({ ...counts, moreFeedback: found.moreFeedback, recent: found.recent, people: found.people });

  if (several && body.confirmRuns !== counts.runs) {
    return NextResponse.json({ error: `These ids now have ${counts.runs} runs, not ${body.confirmRuns}. This request deleted nothing. Find their runs again.` }, { status: 409 });
  }
  const people = found.people.filter((person) => subject.kind === "run" || person.runs || person.feedback || person.other).map((person) => ({ ...person, hash: subjectHash(projectId, subject.kind, person.value) }));
  if (!people.length) return NextResponse.json({ error: "Nothing is left to find for this. This request deleted nothing." }, { status: 404 });
  if (people.some((person) => !person.hash)) return NextResponse.json({ error: "Deletion is not set up on this server." }, { status: 500 });

  // A run's id is known without trace storage, so what the dashboard keeps of it goes even when its steps are gone already.
  const runIds = subject.kind === "run" ? [...subject.values] : found.runs.map((run) => run.runId);
  const eraseRuns = async (sessionIds: string[], sharedSessions: typeof found.sharedSessions) => {
    for (let i = 0; i < Math.max(runIds.length, sessionIds.length, sharedSessions.length); i += BATCH) {
      const batch = { projectId: id, runIds: runIds.slice(i, i + BATCH), sessionIds: sessionIds.slice(i, i + BATCH), sharedSessions: sharedSessions.slice(i, i + BATCH) };
      while ((await convex.mutation(api.projectData.eraseRuns, batch)).hasMore);
    }
  };
  // Late steps make a session's row again. It goes once more, unless someone has started a new run in it since. Shared
  // sessions are not set again: the totals read before the deletion would undo steps the other person sent meanwhile.
  // Only the deleted person is taken off whichever sessions are left.
  const eraseSessionsAgain = async () => {
    for (let i = 0; i < found.sessionIds.length; i += BATCH) {
      await convex.mutation(api.projectData.eraseRuns, { projectId: id, runIds: [], sessionIds: found.sessionIds.slice(i, i + BATCH), emptySessionsOnly: true });
    }
    const kept = [...found.sessionIds, ...found.sharedSessions.map((session) => session.sessionId)];
    for (let i = 0; endUserIds.length && i < kept.length; i += GROUP_BATCH) {
      await convex.mutation(api.projectData.forgetInSessions, { projectId: id, sessionIds: kept.slice(i, i + GROUP_BATCH), endUserIds });
    }
  };
  const endUserIds = subject.kind === "endUser" ? [...subject.values] : [];
  const record = async (started: boolean) => {
    for (const person of people) {
      const entry = { projectId: id, kind: subject.kind, subjectHash: person.hash!, runs: person.runs, steps: person.steps, ...(started ? { started } : {}) };
      await persist(() => convex.mutation(api.projectData.recordErasure, { ...entry, proof: sign(erasureProofText(entry)) ?? undefined }));
    }
  };
  const references = people.map((person) => person.hash!);
  let clearSavedCopies: () => Promise<void>;
  // The dashboard copies go first and trace storage last, so a request that fails part way still finds the same
  // runs in trace storage when it is repeated, and finishes the job. The first audit entry is there before anything
  // is deleted, so a request that is cut off leaves a record too.
  try {
    const groups = runIds.length ? await findSubjectErrorGroups(projectId, subject) : [];
    const keys = [...runIds.map((runId) => spansKey(projectId, runId)), ...STATS_DAYS.map((days) => statsKey(projectId, days))];
    clearSavedCopies = async () => {
      for (let i = 0; i < groups.length; i += GROUP_BATCH) await convex.mutation(api.projectData.eraseLeftovers, { projectId: id, endUserIds: [], errorGroups: groups.slice(i, i + GROUP_BATCH) });
      await deleteKeys(keys);
    };
    await record(true);
    await eraseRuns(found.sessionIds, found.sharedSessions);
    await clearSavedCopies();
    await persist(() => deleteRunAnalytics(projectId, runIds));
  } catch (error) {
    console.error("Erasure did not finish:", error);
    return NextResponse.json({ error: "The deletion did not finish. Run it again with the same ids to delete the rest." }, { status: 503 });
  }
  try {
    // Once more, for steps that arrived meanwhile and for what a page or a job saved while the steps were still there.
    await persist(() => eraseRuns([], []));
    await persist(eraseSessionsAgain);
    await persist(() => deleteRunAnalytics(projectId, runIds));
    await persist(clearSavedCopies);
    // What carries a person's id outside their runs goes last: it is how a repeat still finds someone whose runs are gone.
    await persist(async () => {
      if (endUserIds.length) while ((await convex.mutation(api.projectData.eraseLeftovers, { projectId: id, endUserIds, errorGroups: [] })).hasMore);
    });
    await record(false);
  } catch (error) {
    console.error("Erasure finished without its last clean-up or audit entry:", error);
    return NextResponse.json({ error: `The runs are deleted, but the last clean-up did not finish. Run it again with the same ids. If nothing is found then, copies made during the deletion may be left: contact support with reference ${references.join(", ")}.` }, { status: 500 });
  }
  return NextResponse.json({ ok: true, ...counts, references });
}
