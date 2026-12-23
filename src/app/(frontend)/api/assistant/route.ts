import { NextRequest, NextResponse } from "next/server";

import { isAuthenticated } from "@/lib/auth-server";
import { ASSISTANT_SYSTEM_PROMPT, buildAssistantPrompt, failureReply, parseAssistantReply, sanitizeContext, sanitizeTurns, type AssistantContext } from "@/lib/assistant";
import { startAi } from "@/lib/free-ai";
import { chainCalls, completeWithFallback, streamWithFallback } from "@/lib/llm-chain";
import { consumeRateLimit } from "@/lib/redis-cache";
import { getClientIp } from "@/lib/client-ip";
import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { getAuthedConvexClient } from "@/lib/convex-server";
import { getSpansForRun } from "@/lib/tinybird";
import { buildDigest, type AskSpan } from "@/lib/ask-ai";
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
  // A question about an open run reads its steps. A project with its own model connection is always answered on that one;
  // otherwise such a question uses one of the project's AI checks on Uncoil's key, like every other AI feature.
  const convex = context.projectId ? await getAuthedConvexClient().catch(() => null) : null;
  const runDigest = convex ? await openRunDigest(convex, context.projectId, context.runId) : undefined;
  const own = convex && context.projectId ? await getProjectLlm(convex, context.projectId).catch(() => null) : null;
  const promptFor = (shared: AssistantContext) => ({
    system: ASSISTANT_SYSTEM_PROMPT,
    user: buildAssistantPrompt(shared, turns, runDigest),
    temperature: 0.2,
    maxOutputTokens: 700,
    timeoutMs: 25_000,
  });
  const keys = { alt: alt || undefined, openai };
  const models = { alt: process.env.ASK_AI_ALT_MODEL, openai: (process.env.UNCOIL_ASK_AI_MODEL ?? process.env.TRACIFY_ASK_AI_MODEL) };
  const configured = Boolean(alt || openai);

  const finish = (done: ReturnType<typeof parseAssistantReply>) => body?.stream === true
    ? new Response(`${JSON.stringify({ done })}\n`, { headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store" } })
    : NextResponse.json(done);
  const answerOnOwnKey = async (connection: ProjectLlm) => {
    const answer = await askOwnModel(connection, promptFor(context));
    return finish(answer.text ? parseAssistantReply(answer.text) : { reply: answer.error ?? failureReply(true), action: null });
  };
  if (own) return answerOnOwnKey(own);
  if (!configured) return finish({ reply: failureReply(false), action: null });
  const client = convex ?? await getAuthedConvexClient();
  // Uncoil's AI only gets the names of projects that turned it on. With no project open, nothing else about one is sent.
  const allowed = new Set<string>(await client.query(api.aiChecks.hostedAiProjects, {}).catch(() => []));
  const shared = { ...context, projects: context.projects.filter((project) => allowed.has(project.id)) };
  const prompt = promptFor(context.projectId ? shared : { ...shared, projectName: null, alerts: [], views: [] });
  const ai = await startAi({ convex: client, projectId: context.projectId, check: Boolean(runDigest), calls: chainCalls(keys, models, prompt) });
  if (!ai.ok) return NextResponse.json({ error: ai.error }, { status: ai.status });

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
          send({ done: result.text ? parseAssistantReply(result.text) : { reply: failureReply(false), action: null } });
        } catch {
          send({ done: { reply: failureReply(false), action: null } });
        }
        try { controller.close(); } catch { /* already closed by the reader */ }
      },
    });
    return new Response(stream, { headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store, no-transform", "x-accel-buffering": "no" } });
  }

  const result = await ai.run(() => completeWithFallback("Assistant", keys, models, prompt), (answer) => answer.text.length > 0);
  if (!result.text) return NextResponse.json({ reply: failureReply(false), action: null });
  return NextResponse.json(parseAssistantReply(result.text));
}
