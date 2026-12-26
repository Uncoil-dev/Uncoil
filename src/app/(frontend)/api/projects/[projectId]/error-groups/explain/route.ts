import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { NextResponse, type NextRequest } from "next/server";
import type { AskSpan } from "@/lib/ask-ai";
import { getAuthedConvexClient } from "@/lib/convex-server";
import { explainOnce } from "@/lib/explain-model";
import { GROUP_EXPLAIN_SYSTEM, groupExplainPrompt, readGroupExplanation, safeGroupExplanation } from "@/lib/group-explain";
import { openOwnConnection } from "@/lib/own-connection";
import { denyProjectAccess } from "@/lib/project-route-access";
import { getSpansForRun } from "@/lib/tinybird";

export const maxDuration = 30;

/**
 * Cause and fix for one error group, written by a model from the group's example run. The first answer is saved for
 * the whole project, so each group costs one call: on the project's own model connection when it has one, otherwise
 * one AI check on Uncoil's key.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const denied = await denyProjectAccess(request, projectId);
  if (denied) return denied;

  const body = await request.json().catch(() => null) as { signature?: unknown; runId?: unknown; tool?: unknown; errorType?: unknown; message?: unknown } | null;
  const signature = typeof body?.signature === "string" ? body.signature : "";
  const runId = typeof body?.runId === "string" ? body.runId : "";
  if (!signature || signature.length > 64 || !/^[\w.:-]{1,120}$/.test(runId)) return NextResponse.json({ error: "Pick an error group with an example run." }, { status: 422 });
  const text = (value: unknown) => (typeof value === "string" ? value.slice(0, 300) : undefined);

  const convex = await getAuthedConvexClient();
  const project = projectId as Id<"projects">;
  const group = { tool: text(body?.tool), errorType: text(body?.errorType), message: text(body?.message) };
  const saved = await convex.query(api.errorGroups.explanation, { projectId: project, signature });
  // Saved rows can predate the safety rules, so they are checked on every read.
  if (saved) return NextResponse.json(safeGroupExplanation(saved, group));

  const run = await convex.query(api.agentRuns.getByRunIdForViewer, { projectId: project, runId }).catch(() => null);
  if (!run) return NextResponse.json({ error: "That example run is no longer available." }, { status: 404 });
  const spans = (await getSpansForRun(runId, projectId).catch(() => [])) as AskSpan[];
  if (!spans.length) return NextResponse.json({ error: "That example run has no steps to read yet." }, { status: 404 });

  const { own, stop } = await openOwnConnection(convex, projectId);
  if (stop) return stop;
  const reply = await explainOnce(convex, projectId, own, { label: "Error group explanation", system: GROUP_EXPLAIN_SYSTEM, user: groupExplainPrompt(group, spans), readable: (text) => readGroupExplanation(text, group) !== null });
  if ("status" in reply) return NextResponse.json(reply.body, { status: reply.status });

  const explanation = readGroupExplanation(reply.text, group);
  if (!explanation) return NextResponse.json({ error: "Couldn't explain this error right now. Try again in a minute." }, { status: 502 });
  return NextResponse.json(safeGroupExplanation(await convex.mutation(api.errorGroups.saveExplanation, { projectId: project, signature, ...explanation, serverSecret: process.env.EVALUATION_INTERNAL_SECRET }), group));
}
