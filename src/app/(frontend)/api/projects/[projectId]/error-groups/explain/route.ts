import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { NextResponse, type NextRequest } from "next/server";
import { AI_DOWN_MESSAGE } from "@/lib/ai-answer";
import type { AskSpan } from "@/lib/ask-ai";
import { getAuthedConvexClient } from "@/lib/convex-server";
import { GROUP_EXPLAIN_SYSTEM, groupExplainPrompt, readGroupExplanation, safeGroupExplanation } from "@/lib/group-explain";
import { startAi } from "@/lib/free-ai";
import { chainCalls, completeWithFallback } from "@/lib/llm-chain";
import { ownConnectionModel, ownKeyErrorMessage } from "@/lib/llm-providers";
import { openAiUsage, tracedJsonRequest } from "@/lib/llm-trace";
import { providerForKey } from "@/lib/openai-chat";
import { chatUrl, getProjectLlm } from "@/lib/project-llm";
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

  const own = await getProjectLlm(convex, projectId).catch(() => null);
  const keys = hostedKeys();
  if (!own && !keys.alt && !keys.openai) return NextResponse.json({ error: AI_DOWN_MESSAGE }, { status: 503 });
  const user = groupExplainPrompt(group, spans);
  const models = { alt: process.env.ASK_AI_ALT_MODEL, openai: process.env.UNCOIL_ASK_AI_MODEL || "gpt-4o-mini" };
  const prompt = { system: GROUP_EXPLAIN_SYSTEM, user, temperature: 0.1, maxOutputTokens: 400, timeoutMs: 20_000 };
  const ai = await startAi({ convex, projectId, own, check: true, calls: chainCalls(keys, models, prompt) });
  if (!ai.ok) return NextResponse.json({ error: ai.error, limit: ai.status === 429 }, { status: ai.status });

  let raw = "";
  if (own) {
    const model = ownConnectionModel(own.provider, own.model, "gpt-4o-mini");
    const { response, data } = await tracedJsonRequest<{ choices?: Array<{ message?: { content?: string } }> }>({ provider: own.provider, model, operation: "Error group explanation", keySource: "project", usage: openAiUsage }, () => fetch(chatUrl(own.baseUrl), {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(25_000),
      headers: { "content-type": "application/json", authorization: `Bearer ${own.apiKey}` },
      body: JSON.stringify({ model, temperature: 0.1, messages: [{ role: "system", content: GROUP_EXPLAIN_SYSTEM }, { role: "user", content: user }] }),
    })).catch(() => ({ response: null, data: null }));
    if (response && !response.ok) return NextResponse.json({ error: ownKeyErrorMessage(response.status) }, { status: 502 });
    raw = data?.choices?.[0]?.message?.content ?? "";
  } else {
    raw = (await ai.run(() => completeWithFallback("Error group explanation", keys, models, prompt), (result) => readGroupExplanation(result.text, group) !== null)).text;
    if (!raw) return NextResponse.json({ error: AI_DOWN_MESSAGE }, { status: 503 });
  }

  const explanation = readGroupExplanation(raw, group);
  if (!explanation) return NextResponse.json({ error: "Couldn't explain this error right now. Try again in a minute." }, { status: 502 });
  return NextResponse.json(safeGroupExplanation(await convex.mutation(api.errorGroups.saveExplanation, { projectId: project, signature, ...explanation }), group));
}
