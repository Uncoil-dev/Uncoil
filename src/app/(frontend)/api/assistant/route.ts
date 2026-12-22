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
import { buildDigest, type AskSpan } from "@/lib/ask-ai";
import { chatUrl, getProjectLlm, type ProjectLlm } from "@/lib/project-llm";
import { DEFAULT_SMALL_MODEL, ownChatBody, ownConnectionModel, ownKeyErrorMessage } from "@/lib/llm-providers";
import { openAiUsage, tracedJsonRequest } from "@/lib/llm-trace";
import { AI_CHECK_LIMIT_MESSAGE } from "@/lib/plan-limits";

/** Answers on the project's own model connection, so questions about its runs use the customer's key, not Uncoil's. */
async function askOwnModel(own: ProjectLlm, prompt: { system: string; user: string }): Promise<{ text: string; error?: string }> {
  const model = ownConnectionModel(own.provider, own.model, DEFAULT_SMALL_MODEL);
  const { response, data } = await tracedJsonRequest<{ choices?: Array<{ message?: { content?: string } }> }>({ provider: own.provider, model, operation: "Assistant", keySource: "project", usage: openAiUsage }, () => fetch(chatUrl(own.baseUrl), {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(25_000),
    headers: { "content-type": "application/json", authorization: `Bearer ${own.apiKey}` },
    body: JSON.stringify(ownChatBody(model, [{ role: "system", content: prompt.system }, { role: "user", content: prompt.user }], { temperature: 0.2 })),
  })).catch(() => ({ response: null, data: null }));
  if (response && !response.ok) return { text: "", error: ownKeyErrorMessage(response.status) };
  return { text: data?.choices?.[0]?.message?.content ?? "" };
}

/** Steps of the run open on screen, for a person who can see that run; undefined when there is none or it can't be read. */
async function openRunDigest(convex: Awaited<ReturnType<typeof getAuthedConvexClient>>, projectId: string | null, runId: string | null): Promise<string | undefined> {
  if (!projectId || !runId) return undefined;
  try {
    const run = await convex.query(api.agentRuns.getByRunIdForViewer, { projectId: projectId as Id<"projects">, runId });
    if (!run) return undefined;
    const spans = (await getSpansForRun(runId, projectId)) as AskSpan[];
    return spans.length ? buildDigest(spans) : undefined;
  } catch {
    return undefined;
  }
}

export const maxDuration = 30;

const recent = new Map<string, number[]>();

function limit(name: string, fallback: number) {
  const value = Number((process.env[name] ?? process.env[name.replace("UNCOIL_", "TRACIFY_")]) ?? fallback);
  return Number.isFinite(value) ? Math.min(1000, Math.max(1, Math.floor(value))) : fallback;
}

/** The dashboard assistant proposes one action per turn. It runs nothing: the browser runs an approved action with the person's own sign-in. */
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
  // A question about an open run reads its steps. It runs on the project's own model connection when there is one;
  // otherwise it uses one of the project's AI checks on Uncoil's key, like every other AI feature.
  const convex = context.runId ? await getAuthedConvexClient().catch(() => null) : null;
  const runDigest = convex ? await openRunDigest(convex, context.projectId, context.runId) : undefined;
  const own = convex && runDigest && context.projectId ? await getProjectLlm(convex, context.projectId).catch(() => null) : null;
  const prompt = {
    system: ASSISTANT_SYSTEM_PROMPT,
    user: buildAssistantPrompt(context, turns, runDigest),
    temperature: 0.2,
    maxOutputTokens: 700,
    timeoutMs: 25_000,
  };
  const keys = { alt: alt || undefined, openai };
  const models = { alt: process.env.ASK_AI_ALT_MODEL, openai: (process.env.UNCOIL_ASK_AI_MODEL ?? process.env.TRACIFY_ASK_AI_MODEL) };
  const configured = Boolean(alt || openai);
  const busyFrom = (failures: string[]) => failures.some((failure) => failure === "rate" || failure === "quota");

  if (own) {
    const answer = await askOwnModel(own, prompt);
    const done = answer.text ? parseAssistantReply(answer.text) : { reply: answer.error ?? failureReply(false, true), action: null };
    if (body?.stream === true) return new Response(`${JSON.stringify({ done })}\n`, { headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store" } });
    return NextResponse.json(done);
  }
  if (convex && runDigest && context.projectId && (await convex.mutation(api.evaluators.useAiCheck, { projectId: context.projectId as Id<"projects"> }).catch(() => false)) !== true) {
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
          send({ done: result.text ? parseAssistantReply(result.text) : { reply: failureReply(busyFrom(result.failures), configured), action: null } });
        } catch {
          send({ done: { reply: failureReply(false, configured), action: null } });
        }
        controller.close();
      },
    });
    return new Response(stream, { headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store, no-transform", "x-accel-buffering": "no" } });
  }

  const result = await completeWithFallback("Assistant", keys, models, prompt);
  if (!result.text) return NextResponse.json({ reply: failureReply(busyFrom(result.failures), configured), action: null });
  return NextResponse.json(parseAssistantReply(result.text));
}
