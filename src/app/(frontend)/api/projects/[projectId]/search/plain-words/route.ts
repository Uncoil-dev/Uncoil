import { customerFetch } from "@/lib/customer-fetch";
import { NextResponse, type NextRequest } from "next/server";
import { getAuthedConvexClient } from "@/lib/convex-server";
import { AI_DOWN_MESSAGE } from "@/lib/ai-answer";
import { startAi } from "@/lib/free-ai";
import { hostedAltKey, hostedKey } from "@/lib/hosted-keys";
import { chainCalls, completeWithFallback } from "@/lib/llm-chain";
import { DEFAULT_SMALL_MODEL, ownChatBody, ownConnectionModel, ownKeyErrorMessage } from "@/lib/llm-providers";
import { openAiUsage, tracedJsonRequest } from "@/lib/llm-trace";
import { providerForKey } from "@/lib/openai-chat";
import { MAX_PLAIN_WORDS, plainWordsPrompt, readPlainWords } from "@/lib/plain-words-filter";
import { denyProjectAccess } from "@/lib/project-route-access";
import { openOwnConnection } from "@/lib/own-connection";
import { chatUrl } from "@/lib/project-llm";

export const maxDuration = 30;

/** The hosted key for this feature: the alternate provider if set, else a dedicated or OpenAI key. Anthropic keys are not used here. */
function hostedKeys() {
  const key = hostedKey("UNCOIL_ASK_AI_API_KEY", "OPENAI_API_KEY");
  return { alt: hostedAltKey(), openai: key && providerForKey(key) === "openai" ? key : undefined };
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
  if (!own && !keys.alt && !keys.openai) return NextResponse.json({ error: AI_DOWN_MESSAGE }, { status: 503 });
  const system = plainWordsPrompt();
  const models = { alt: process.env.ASK_AI_ALT_MODEL, openai: process.env.UNCOIL_ASK_AI_MODEL || DEFAULT_SMALL_MODEL };
  const prompt = { system, user: text, temperature: 0, maxOutputTokens: 800, timeoutMs: 15_000 };
  const ai = await startAi({ convex, projectId, own, check: true, calls: chainCalls(keys, models, prompt) });
  if (!ai.ok) return NextResponse.json({ error: ai.error, limit: ai.status === 429 }, { status: ai.status });

  let raw = "";
  if (own) {
    const model = ownConnectionModel(own.provider, own.model, DEFAULT_SMALL_MODEL);
    const { response, data } = await tracedJsonRequest<{ choices?: Array<{ message?: { content?: string } }> }>({ provider: own.provider, model, operation: "Plain-words filter", keySource: "project", usage: openAiUsage }, () => customerFetch(chatUrl(own.baseUrl), {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(20_000),
      headers: { "content-type": "application/json", authorization: `Bearer ${own.apiKey}` },
      body: JSON.stringify(ownChatBody(model, [{ role: "system", content: system }, { role: "user", content: text }], { temperature: 0 })),
    })).catch(() => ({ response: null, data: null }));
    if (response && !response.ok) return NextResponse.json({ error: ownKeyErrorMessage(response.status) }, { status: 502 });
    raw = data?.choices?.[0]?.message?.content ?? "";
  } else {
    raw = (await ai.run(() => completeWithFallback("Plain-words filter", keys, models, prompt), (result) => result.text.length > 0)).text;
    if (!raw) return NextResponse.json({ error: AI_DOWN_MESSAGE }, { status: 503 });
  }

  const result = readPlainWords(raw, Date.now(), offset);
  if (!result) return NextResponse.json({ error: "Couldn't turn that into filters. Try naming a user, a model, a status or a time, or type filters like status:error." }, { status: 422 });
  return NextResponse.json(result);
}
