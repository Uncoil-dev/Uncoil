import { NextRequest, NextResponse } from "next/server";

import { getToken, isAuthenticated } from "@/lib/auth-server";
import { ASSISTANT_SYSTEM_PROMPT, buildAssistantPrompt, failureReply, parseAssistantReply, sanitizeContext, sanitizeTurns, type AssistantContext } from "@/lib/assistant";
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
import { hostedAltKey, hostedKey } from "@/lib/hosted-keys";
import { askOwnModel } from "@/lib/own-chat";
import { openOwnConnection } from "@/lib/own-connection";
import { initialIdentity } from "@/lib/project-gate-state";
import { AI_USED_UP_TODAY_MESSAGE } from "@/lib/plan-limits";

/** The steps of the run a chat is about, for a person who may open that run. */
async function readRun(convex: Awaited<ReturnType<typeof getAuthedConvexClient>>, projectId: string, runId: string): Promise<AskSpan[] | null> {
  const run = await convex.query(api.agentRuns.getByRunIdForViewer, { projectId: projectId as Id<"projects">, runId });
  return run ? ((await getSpansForRun(runId, projectId)) as AskSpan[]) : null;
}

export const maxDuration = 30;

const recent = new Map<string, number[]>();
/** How many people's worth of messages one network address may send. */
const NETWORK_FACTOR = 5;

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
  // Counted per signed-in person, so people behind one office or mobile network don't use up each other's messages.
  // The network has its own, much higher limit, because the account is read from the token before Convex has verified it.
  const ip = getClientIp(req.headers, "anonymous");
  const person = initialIdentity(await getToken())?.split(":")[0];
  const perMinute = limit("UNCOIL_ASSISTANT_ACTIONS_PER_MINUTE", 20);
  const perDay = limit("UNCOIL_ASSISTANT_ACTIONS_PER_DAY", 300);
  const now = Date.now();
  const counters = [{ key: `ip:${ip}`, perMinute: perMinute * NETWORK_FACTOR, perDay: perDay * NETWORK_FACTOR }, ...(person ? [{ key: `person:${person}`, perMinute, perDay }] : [])];
  const tooFast = () => NextResponse.json({ error: "That was a lot of messages in one minute. Wait a minute, then send it again." }, { status: 429 });
  for (const counter of counters) {
    const hits = (recent.get(counter.key) ?? []).filter((time) => now - time < 60_000);
    if (hits.length >= counter.perMinute) return tooFast();
    recent.set(counter.key, [...hits, now]);
  }
  try {
    for (const counter of counters) {
      const minute = await consumeRateLimit(`uncoil:dashassist:min:${counter.key}`, 1, counter.perMinute, 60);
      const day = await consumeRateLimit(`uncoil:dashassist:day:${counter.key}:${new Date(now).toISOString().slice(0, 10)}`, 1, counter.perDay, 86_400);
      if (!day.allowed) return NextResponse.json({ error: "You've reached today's assistant limit." }, { status: 429 });
      if (!minute.allowed) return tooFast();
    }
  } catch {
    // Redis is optional; the in-memory guard stays active.
  }

  // With a usable alternate provider set, OpenAI is not used at all.
  const alt = hostedAltKey();
  const openai = alt ? undefined : hostedKey("UNCOIL_ASK_AI_API_KEY", "TRACIFY_ASK_AI_API_KEY", "OPENAI_API_KEY");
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
  const promptFor = (shared: AssistantContext) => ({
    system: aboutRun ? RUN_CHAT_SYSTEM_PROMPT : ASSISTANT_SYSTEM_PROMPT,
    user: aboutRun ? buildRunChatPrompt(spans, turns) : buildAssistantPrompt(shared, turns),
    temperature: 0.2,
    maxOutputTokens: 1200, // Hidden thinking counts too, so a short answer needs this much room.
    timeoutMs: 25_000,
  });
  const keys = { alt, openai };
  const models = { alt: process.env.ASK_AI_ALT_MODEL, openai: (process.env.UNCOIL_ASK_AI_MODEL ?? process.env.TRACIFY_ASK_AI_MODEL) };
  const configured = Boolean(alt || openai);
  const failedReply = (failures: string[]) => failures.at(-1) === "daily" ? AI_USED_UP_TODAY_MESSAGE : failureReply(false);

  if (own) {
    const answer = await askOwnModel("Assistant", own, promptFor(context));
    return finish(answer.text ? parseAssistantReply(answer.text, !aboutRun) : { reply: answer.error ?? failureReply(true), action: null });
  }
  // With no model switched on there is nothing to pay for, so no check is used up.
  if (!configured) return finish({ reply: failureReply(false), action: null });
  const client = convex ?? await getAuthedConvexClient();
  // Uncoil's AI only gets the names of projects that turned it on. With no project open, nothing else about one is sent.
  const allowed = new Set<string>(await client.query(api.aiChecks.hostedAiProjects, {}).catch(() => []));
  const shared = { ...context, projects: context.projects.filter((project) => allowed.has(project.id)) };
  const prompt = promptFor(context.projectId ? shared : { ...shared, projectName: null, alerts: [], views: [] });
  const ai = await startAi({ convex: client, projectId: context.projectId, check: aboutRun, calls: chainCalls(keys, models, prompt) });
  if (!ai.ok) return NextResponse.json({ error: ai.error, reason: ai.reason }, { status: ai.status });

  // The chat page asks for a stream: pieces of the answer arrive as they are written, then one final message with the parsed reply.
  if (body?.stream === true) {
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        // Someone who closes the chat must not break off the call: a chat that was read and closed would look like a failed one and get its check back.
        let open = true;
        // An answer that breaks off counts, because its first part was read.
        let shown = false;
        const send = (line: unknown) => {
          if (!open) return;
          try { controller.enqueue(encoder.encode(`${JSON.stringify(line)}\n`)); } catch { open = false; }
        };
        try {
          const result = await ai.run(() => streamWithFallback("Assistant", keys, models, prompt, (piece) => { shown = true; send({ delta: piece }); }), (answer) => shown || answer.text.length > 0);
          send({ done: result.text ? parseAssistantReply(result.text, !aboutRun) : { reply: failedReply(result.failures), action: null } });
        } catch {
          send({ done: { reply: failureReply(false), action: null } });
        }
        try { controller.close(); } catch { /* already closed by the reader */ }
      },
    });
    return new Response(stream, { headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store, no-transform", "x-accel-buffering": "no" } });
  }

  const result = await ai.run(() => completeWithFallback("Assistant", keys, models, prompt), (answer) => answer.text.length > 0);
  if (!result.text) return NextResponse.json({ reply: failedReply(result.failures), action: null });
  return NextResponse.json(parseAssistantReply(result.text, !aboutRun));
}
