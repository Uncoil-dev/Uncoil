import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { NextResponse, type NextRequest } from "next/server";
import type { AskSpan } from "@/lib/ask-ai";
import { getAuthedConvexClient } from "@/lib/convex-server";
import { GROUP_EXPLAIN_SYSTEM, groupExplainPrompt, readGroupExplanation, safeGroupExplanation } from "@/lib/group-explain";
import { completeWithFallback } from "@/lib/llm-chain";
import { DEFAULT_SMALL_MODEL, ownChatBody, ownConnectionModel, ownKeyErrorMessage } from "@/lib/llm-providers";
import { openAiUsage, tracedJsonRequest } from "@/lib/llm-trace";
import { providerForKey } from "@/lib/openai-chat";
import { AI_CHECK_LIMIT_MESSAGE } from "@/lib/plan-limits";
import { openOwnConnection } from "@/lib/own-connection";
import { chatUrl } from "@/lib/project-llm";
import { denyProjectAccess } from "@/lib/project-route-access";
import { getSpansForRun } from "@/lib/tinybird";

export const maxDuration = 30;

function hostedKeys() {
  const openai = process.env.UNCOIL_ASK_AI_API_KEY || process.env.OPENAI_API_KEY || "";
  return { alt: process.env.ASK_AI_ALT_API_KEY || undefined, openai: openai && providerForKey(openai) === "openai" ? openai : undefined };
}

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
  const keys = hostedKeys();
  if (!own && !keys.alt && !keys.openai) return NextResponse.json({ error: "AI explanations are not switched on for this workspace." }, { status: 503 });
  if (!own && (await convex.mutation(api.evaluators.useAiCheck, { projectId: project })) !== true) {
    return NextResponse.json({ error: AI_CHECK_LIMIT_MESSAGE, limit: true }, { status: 429 });
  }

  const user = groupExplainPrompt(group, spans);
  let raw = "";
  if (own) {
    const model = ownConnectionModel(own.provider, own.model, DEFAULT_SMALL_MODEL);
    const { response, data } = await tracedJsonRequest<{ choices?: Array<{ message?: { content?: string } }> }>({ provider: own.provider, model, operation: "Error group explanation", keySource: "project", usage: openAiUsage }, () => fetch(chatUrl(own.baseUrl), {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(25_000),
      headers: { "content-type": "application/json", authorization: `Bearer ${own.apiKey}` },
      body: JSON.stringify(ownChatBody(model, [{ role: "system", content: GROUP_EXPLAIN_SYSTEM }, { role: "user", content: user }], { temperature: 0.1 })),
    })).catch(() => ({ response: null, data: null }));
    if (response && !response.ok) return NextResponse.json({ error: ownKeyErrorMessage(response.status) }, { status: 502 });
    raw = data?.choices?.[0]?.message?.content ?? "";
  } else {
    raw = (await completeWithFallback("Error group explanation", keys, { alt: process.env.ASK_AI_ALT_MODEL, openai: process.env.UNCOIL_ASK_AI_MODEL || DEFAULT_SMALL_MODEL }, { system: GROUP_EXPLAIN_SYSTEM, user, temperature: 0.1, maxOutputTokens: 400, timeoutMs: 20_000 })).text;
  }

  const explanation = readGroupExplanation(raw, group);
  if (!explanation) return NextResponse.json({ error: "Couldn't explain this error right now. Try again in a minute." }, { status: 502 });
  return NextResponse.json(safeGroupExplanation(await convex.mutation(api.errorGroups.saveExplanation, { projectId: project, signature, ...explanation, serverSecret: process.env.EVALUATION_INTERNAL_SECRET }), group));
}
