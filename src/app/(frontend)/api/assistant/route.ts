import { NextRequest, NextResponse } from "next/server";

import { isAuthenticated } from "@/lib/auth-server";
import { ASSISTANT_SYSTEM_PROMPT, buildAssistantPrompt, failureReply, parseAssistantReply, sanitizeContext, sanitizeTurns } from "@/lib/assistant";
import { startAi } from "@/lib/free-ai";
import { chainCalls, completeWithFallback, streamWithFallback } from "@/lib/llm-chain";
import { consumeRateLimit } from "@/lib/redis-cache";
import { getClientIp } from "@/lib/client-ip";
import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { getAuthedConvexClient } from "@/lib/convex-server";
import { getSpansForRun } from "@/lib/tinybird";
import type { AskSpan } from "@/lib/ask-ai";
import { buildRunChatPrompt, RUN_CHAT_SYSTEM_PROMPT } from "@/lib/assistant-run";
import { chatUrl, getProjectLlm, type ProjectLlm } from "@/lib/project-llm";
import { ownConnectionModel, ownKeyErrorMessage } from "@/lib/llm-providers";
import { openAiUsage, tracedJsonRequest } from "@/lib/llm-trace";

/** Answers on the project's own model connection, so questions about its runs use the customer's key, not Uncoil's. */
async function askOwnModel(own: ProjectLlm, prompt: { system: string; user: string }): Promise<{ text: string; error?: string }> {
  const model = ownConnectionModel(own.provider, own.model, "gpt-4o-mini");
  const { response, data } = await tracedJsonRequest<{ choices?: Array<{ message?: { content?: string } }> }>({ provider: own.provider, model, operation: "Assistant", keySource: "project", usage: openAiUsage }, () => fetch(chatUrl(own.baseUrl), {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(25_000),
    headers: { "content-type": "application/json", authorization: `Bearer ${own.apiKey}` },
    body: JSON.stringify({ model, temperature: 0.2, messages: [{ role: "system", content: prompt.system }, { role: "user", content: prompt.user }] }),
  })).catch(() => ({ response: null, data: null }));
  if (response && !response.ok) return { text: "", error: ownKeyErrorMessage(response.status) };
  return { text: data?.choices?.[0]?.message?.content ?? "" };
}

/** The steps of the run a chat is about, for a person who may open that run. */
async function readRun(convex: Awaited<ReturnType<typeof getAuthedConvexClient>>, projectId: string, runId: string): Promise<AskSpan[] | null> {
  const run = await convex.query(api.agentRuns.getByRunIdForViewer, { projectId: projectId as Id<"projects">, runId });
  return run ? ((await getSpansForRun(runId, projectId)) as AskSpan[]) : null;
}

export const maxDuration = 30;

const recent = new Map<string, number[]>();

function limit(name: string, fallback: number) {
  const value = Number((process.env[name] ?? process.env[name.replace("UNCOIL_", "TRACIFY_")]) ?? fallback);
  return Number.isFinite(value) ? Math.min(1000, Math.max(1, Math.floor(value))) : fallback;
}

/**
 * The dashboard assistant proposes one action per turn. It runs nothing: the browser runs an approved action with the
 * person's own sign-in. A chat about a run only reads, because the run's text could tell the model to act.
 */
export async function POST(req: NextRequest) {
  if (!(await isAuthenticated())) return NextResponse.json({ error: "Please sign in again." }, { status: 401 });

  const body = await req.json().catch(() => null) as { messages?: unknown; context?: unknown; stream?: unknown } | null;
  const turns = sanitizeTurns(body?.messages);
  if (!turns.length || turns[turns.length - 1].role === "assistant") return NextResponse.json({ error: "Say something first." }, { status: 422 });

  const context = sanitizeContext(body?.context);
  const ip = getClientIp(req.headers, "anonymous");
  const perMinute = limit("UNCOIL_ASSISTANT_ACTIONS_PER_MINUTE", 15);
  const perDay = limit("UNCOIL_ASSISTANT_ACTIONS_PER_DAY", 300);
  const now = Date.now();
  const hits = (recent.get(ip) ?? []).filter((time) => now - time < 60_000);
  if (hits.length >= perMinute) return NextResponse.json({ error: "Too many messages. Wait a moment." }, { status: 429 });
  recent.set(ip, [...hits, now]);
  try {
    const minute = await consumeRateLimit(`uncoil:dashassist:min:${ip}`, 1, perMinute, 60);
    const day = await consumeRateLimit(`uncoil:dashassist:day:${ip}:${new Date(now).toISOString().slice(0, 10)}`, 1, perDay, 86_400);
    if (!minute.allowed || !day.allowed) return NextResponse.json({ error: !day.allowed ? "You've reached today's assistant limit." : "Too many messages. Wait a moment." }, { status: 429 });
  } catch {
    // Redis is optional; the in-memory guard stays active.
  }

  const alt = process.env.ASK_AI_ALT_API_KEY || "";
  const openai = alt ? undefined : (process.env.UNCOIL_ASK_AI_API_KEY ?? process.env.TRACIFY_ASK_AI_API_KEY) || process.env.OPENAI_API_KEY || undefined;
  // A chat about a run reads its steps. It runs on the project's own model connection when there is one;
  // otherwise it uses one of the project's AI checks on Uncoil's key, like every other AI feature.
  // It never falls back to a general chat: that one can propose actions and is not counted against the checks.
  const finish = (done: ReturnType<typeof parseAssistantReply>) => body?.stream === true
    ? new Response(`${JSON.stringify({ done })}\n`, { headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store" } })
    : NextResponse.json(done);
  const aboutRun = context.runId !== null;
  let convex: Awaited<ReturnType<typeof getAuthedConvexClient>> | null = null;
  let spans: AskSpan[] = [];
  if (context.runId) {
    try {
      convex = await getAuthedConvexClient();
      const found = context.projectId ? await readRun(convex, context.projectId, context.runId) : null;
      if (!found) return NextResponse.json({ error: "I can't open that run. It may be deleted, or you may not have access to it." }, { status: 404 });
      spans = found;
    } catch {
      return NextResponse.json({ error: "I couldn't read that run just now. Try again in a moment." }, { status: 503 });
    }
    if (!spans.length) return finish({ reply: "This run has no recorded steps yet, so there is nothing to read.", action: null });
  }
  const own = convex && context.projectId ? await getProjectLlm(convex, context.projectId).catch(() => null) : null;
  const prompt = {
    system: aboutRun ? RUN_CHAT_SYSTEM_PROMPT : ASSISTANT_SYSTEM_PROMPT,
    user: aboutRun ? buildRunChatPrompt(spans, turns) : buildAssistantPrompt(context, turns),
    temperature: 0.2,
    maxOutputTokens: 700,
    timeoutMs: 25_000,
  };
  const keys = { alt: alt || undefined, openai };
  const models = { alt: process.env.ASK_AI_ALT_MODEL, openai: (process.env.UNCOIL_ASK_AI_MODEL ?? process.env.TRACIFY_ASK_AI_MODEL) };
  const configured = Boolean(alt || openai);
  const busyFrom = (failures: string[]) => failures.some((failure) => failure === "rate" || failure === "quota");

  const answerOnOwnKey = async (connection: ProjectLlm) => {
    const answer = await askOwnModel(connection, prompt);
    return finish(answer.text ? parseAssistantReply(answer.text, !aboutRun) : { reply: answer.error ?? failureReply(false, true), action: null });
  };
  if (own) return answerOnOwnKey(own);
  if (!configured) return finish({ reply: failureReply(false, false), action: null });
  const client = convex ?? await getAuthedConvexClient();
  const ai = await startAi({ convex: client, projectId: context.projectId, check: aboutRun, calls: chainCalls(keys, models, prompt) });
  if (!ai.ok) {
    // A general chat runs on Uncoil's key. When free AI is paused, the project's own key takes over, as the message promises.
    const fallback = ai.reason === "budget" && context.projectId ? await getProjectLlm(client, context.projectId).catch(() => null) : null;
    return fallback ? answerOnOwnKey(fallback) : NextResponse.json({ error: ai.error }, { status: ai.status });
  }

  // The chat page asks for a stream: pieces of the answer arrive as they are written, then one final message with the parsed reply.
  if (body?.stream === true) {
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const send = (line: unknown) => controller.enqueue(encoder.encode(`${JSON.stringify(line)}
`));
        try {
          const result = await ai.run(() => streamWithFallback("Assistant", keys, models, prompt, (piece) => send({ delta: piece })));
          send({ done: result.text ? parseAssistantReply(result.text, !aboutRun) : { reply: failureReply(busyFrom(result.failures), configured), action: null } });
        } catch {
          send({ done: { reply: failureReply(false, configured), action: null } });
        }
        controller.close();
      },
    });
    return new Response(stream, { headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store, no-transform", "x-accel-buffering": "no" } });
  }

  const result = await ai.run(() => completeWithFallback("Assistant", keys, models, prompt));
  if (!result.text) return NextResponse.json({ reply: failureReply(busyFrom(result.failures), configured), action: null });
  return NextResponse.json(parseAssistantReply(result.text, !aboutRun));
}
