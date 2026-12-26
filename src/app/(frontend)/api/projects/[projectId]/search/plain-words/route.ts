import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { NextResponse, type NextRequest } from "next/server";
import { getAuthedConvexClient } from "@/lib/convex-server";
import { completeWithFallback } from "@/lib/llm-chain";
import { DEFAULT_SMALL_MODEL, ownChatBody, ownConnectionModel, ownKeyErrorMessage } from "@/lib/llm-providers";
import { openAiUsage, tracedJsonRequest } from "@/lib/llm-trace";
import { providerForKey } from "@/lib/openai-chat";
import { AI_CHECK_LIMIT_MESSAGE } from "@/lib/plan-limits";
import { MAX_PLAIN_WORDS, plainWordsPrompt, readPlainWords } from "@/lib/plain-words-filter";
import { denyProjectAccess } from "@/lib/project-route-access";
import { openOwnConnection } from "@/lib/own-connection";
import { chatUrl } from "@/lib/project-llm";

export const maxDuration = 30;

/** The hosted key for this feature: the alternate provider if set, else a dedicated or OpenAI key. Anthropic keys are not used here. */
function hostedKeys() {
  const openai = process.env.UNCOIL_ASK_AI_API_KEY || process.env.OPENAI_API_KEY || "";
  return { alt: process.env.ASK_AI_ALT_API_KEY || undefined, openai: openai && providerForKey(openai) === "openai" ? openai : undefined };
}

/**
 * Turns a request in plain words ("failed runs from user bob yesterday") into search-box filters. A project's own
 * model connection runs it with no limit; otherwise it runs on Uncoil's key and takes one AI check from the
 * project's daily or monthly allowance.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const denied = await denyProjectAccess(request, projectId);
  if (denied) return denied;

  const body = await request.json().catch(() => null) as { text?: unknown; tzOffsetMinutes?: unknown } | null;
  const text = typeof body?.text === "string" ? body.text.replace(/\s+/g, " ").trim() : "";
  if (!text || text.length > MAX_PLAIN_WORDS) return NextResponse.json({ error: `Describe what you want in 1 to ${MAX_PLAIN_WORDS} characters.` }, { status: 422 });
  const offset = typeof body?.tzOffsetMinutes === "number" && Math.abs(body.tzOffsetMinutes) <= 840 ? body.tzOffsetMinutes : 0;

  const convex = await getAuthedConvexClient();
  const { own, stop } = await openOwnConnection(convex, projectId);
  if (stop) return stop;
  const keys = hostedKeys();
  if (!own && !keys.alt && !keys.openai) return NextResponse.json({ error: "Plain-words filters are not switched on for this workspace. Type filters like status:error instead." }, { status: 503 });
  if (!own && (await convex.mutation(api.evaluators.useAiCheck, { projectId: projectId as Id<"projects"> })) !== true) {
    return NextResponse.json({ error: AI_CHECK_LIMIT_MESSAGE, limit: true }, { status: 429 });
  }

  const system = plainWordsPrompt();
  let raw = "";
  if (own) {
    const model = ownConnectionModel(own.provider, own.model, DEFAULT_SMALL_MODEL);
    const { response, data } = await tracedJsonRequest<{ choices?: Array<{ message?: { content?: string } }> }>({ provider: own.provider, model, operation: "Plain-words filter", keySource: "project", usage: openAiUsage }, () => fetch(chatUrl(own.baseUrl), {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(20_000),
      headers: { "content-type": "application/json", authorization: `Bearer ${own.apiKey}` },
      body: JSON.stringify(ownChatBody(model, [{ role: "system", content: system }, { role: "user", content: text }], { temperature: 0 })),
    })).catch(() => ({ response: null, data: null }));
    if (response && !response.ok) return NextResponse.json({ error: ownKeyErrorMessage(response.status) }, { status: 502 });
    raw = data?.choices?.[0]?.message?.content ?? "";
  } else {
    raw = (await completeWithFallback("Plain-words filter", keys, { alt: process.env.ASK_AI_ALT_MODEL, openai: process.env.UNCOIL_ASK_AI_MODEL || DEFAULT_SMALL_MODEL }, { system, user: text, temperature: 0, maxOutputTokens: 300, timeoutMs: 15_000 })).text;
  }

  const result = readPlainWords(raw, Date.now(), offset);
  if (!result) return NextResponse.json({ error: "Couldn't turn that into filters. Try naming a user, a model, a status or a time, or type filters like status:error." }, { status: 422 });
  return NextResponse.json(result);
}
