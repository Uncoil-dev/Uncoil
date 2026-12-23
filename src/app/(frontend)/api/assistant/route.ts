import { NextRequest, NextResponse } from "next/server";

import { isAuthenticated } from "@/lib/auth-server";
import { ASSISTANT_SYSTEM_PROMPT, buildAssistantPrompt, failureReply, parseAssistantReply, sanitizeContext, sanitizeTurns } from "@/lib/assistant";
import { completeWithFallback, streamWithFallback } from "@/lib/llm-chain";
import { consumeRateLimit } from "@/lib/redis-cache";
import { getClientIp } from "@/lib/client-ip";
import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { getAuthedConvexClient } from "@/lib/convex-server";
import { getSpansForRun } from "@/lib/tinybird";
import type { AskSpan } from "@/lib/ask-ai";
import { buildRunChatPrompt, RUN_CHAT_SYSTEM_PROMPT } from "@/lib/assistant-run";
import { askOwnModel } from "@/lib/own-chat";
import { openOwnConnection } from "@/lib/own-connection";
import { AI_CHECK_LIMIT_MESSAGE, AI_USED_UP_TODAY_MESSAGE } from "@/lib/plan-limits";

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
  // Both kinds of chat run on the project's own model connection when there is one.
  // A chat about a run reads its steps. Without an own connection it uses one of the project's AI checks on Uncoil's key, like every other AI feature.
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
  const { own, stop } = context.projectId ? await openOwnConnection(convex ?? await getAuthedConvexClient(), context.projectId) : { own: null };
  if (stop) return stop;
  const prompt = {
    system: aboutRun ? RUN_CHAT_SYSTEM_PROMPT : ASSISTANT_SYSTEM_PROMPT,
    user: aboutRun ? buildRunChatPrompt(spans, turns) : buildAssistantPrompt(context, turns),
    temperature: 0.2,
    maxOutputTokens: 1200, // Hidden thinking counts too, so a short answer needs this much room.
    timeoutMs: 25_000,
  };
  const keys = { alt: alt || undefined, openai };
  const models = { alt: process.env.ASK_AI_ALT_MODEL, openai: (process.env.UNCOIL_ASK_AI_MODEL ?? process.env.TRACIFY_ASK_AI_MODEL) };
  const configured = Boolean(alt || openai);
  const failedReply = (failures: string[]) => failures.at(-1) === "daily" ? AI_USED_UP_TODAY_MESSAGE : failureReply(failures.some((failure) => failure === "rate" || failure === "quota"), configured);

  if (own) {
    const answer = await askOwnModel("Assistant", own, prompt);
    return finish(answer.text ? parseAssistantReply(answer.text, !aboutRun) : { reply: answer.error ?? failureReply(false, true), action: null });
  }
  // With no model switched on there is nothing to pay for, so no check is used up.
  if (aboutRun && !configured) return finish({ reply: failureReply(false, false), action: null });
  if (convex && context.projectId && (await convex.mutation(api.evaluators.useAiCheck, { projectId: context.projectId as Id<"projects"> }).catch(() => false)) !== true) {
    return NextResponse.json({ error: AI_CHECK_LIMIT_MESSAGE }, { status: 429 });
  }

  // The chat page asks for a stream: pieces of the answer arrive as they are written, then one final message with the parsed reply.
  if (body?.stream === true) {
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const send = (line: unknown) => controller.enqueue(encoder.encode(`${JSON.stringify(line)}
`));
        try {
          const result = await streamWithFallback("Assistant", keys, models, prompt, (piece) => send({ delta: piece }));
          send({ done: result.text ? parseAssistantReply(result.text, !aboutRun) : { reply: failedReply(result.failures), action: null } });
        } catch {
          send({ done: { reply: failureReply(false, configured), action: null } });
        }
        controller.close();
      },
    });
    return new Response(stream, { headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store, no-transform", "x-accel-buffering": "no" } });
  }

  const result = await completeWithFallback("Assistant", keys, models, prompt);
  if (!result.text) return NextResponse.json({ reply: failedReply(result.failures), action: null });
  return NextResponse.json(parseAssistantReply(result.text, !aboutRun));
}
