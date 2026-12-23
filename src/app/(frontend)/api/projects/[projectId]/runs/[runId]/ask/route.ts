import { isAuthenticated } from "@/lib/auth-server";
import { NextRequest, NextResponse } from "next/server";

import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { getAuthedConvexClient } from "@/lib/convex-server";
import { consumeRateLimit } from "@/lib/redis-cache";
import { getSpansForRun } from "@/lib/tinybird";
import { completeWithFallback, streamWithFallback } from "@/lib/llm-chain";
import { askOwnModel } from "@/lib/own-chat";
import { AI_USED_UP_TODAY_MESSAGE } from "@/lib/plan-limits";
import { openOwnConnection } from "@/lib/own-connection";
import { providerForKey } from "@/lib/openai-chat";
import { anthropicUsage, traceOperation, tracedProviderCall } from "@/lib/llm-trace";
import { buildUserMessage, SUGGESTED_QUESTIONS, MAX_QUESTION_LENGTH, quickAnswer, resolveCitations, sanitizeHistory, SYSTEM_PROMPT, type AskAnswer, type AskSpan, type AskTurn } from "@/lib/ask-ai";

export const maxDuration = 30;

const recent = new Map<string, number[]>();

function limit(name: string, fallback: number) {
  const value = Number((process.env[name] ?? process.env[name.replace("UNCOIL_", "TRACIFY_")]) ?? fallback);
  return Number.isFinite(value) ? Math.min(1000, Math.max(1, Math.floor(value))) : fallback;
}

/** Key order: dedicated Ask AI key, then OpenAI, then Anthropic. The key's own prefix decides the provider. */
function askKey() {
  return (process.env.UNCOIL_ASK_AI_API_KEY ?? process.env.TRACIFY_ASK_AI_API_KEY) || process.env.OPENAI_API_KEY || process.env.ANTHROPIC_API_KEY || "";
}

/** An alternate OpenAI-compatible provider (allowed models only) is used when its key is set; then OpenAI, which can cost money, is not used at all. */
function altKey() {
  return process.env.ASK_AI_ALT_API_KEY || "";
}

type AskResult = { answer: AskAnswer | null; busy?: boolean; usedUp?: boolean };

function askClaude(apiKey: string, spans: AskSpan[], question: string, history: AskTurn[]): Promise<{ text: string; busy: boolean }> {
  const model = (process.env.UNCOIL_ASK_AI_MODEL ?? process.env.TRACIFY_ASK_AI_MODEL) || "claude-haiku-5-5";
  return tracedProviderCall({ provider: "anthropic", model, operation: "Ask AI" }, async () => {
    try {
      const response = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: { "content-type": "application/json", "x-api-key": apiKey, "anthropic-version": "2023-06-01" },
        body: JSON.stringify({ model, max_tokens: 600, system: SYSTEM_PROMPT, messages: [{ role: "user", content: buildUserMessage(spans, question, history) }] }),
        signal: AbortSignal.timeout(20_000),
      });
      if (!response.ok) {
        console.error("Ask AI provider error: anthropic", response.status);
        return { value: { text: "", busy: response.status === 429 }, usage: null, status: response.status, failure: `http_${response.status}` };
      }
      const data = await response.json() as { content?: Array<{ type: string; text?: string }> };
      const text = data.content?.filter((block) => block.type === "text").map((block) => block.text ?? "").join("").trim() ?? "";
      return { value: { text, busy: false }, usage: anthropicUsage(data), status: response.status, failure: text ? undefined : "empty" };
    } catch (error) {
      console.error("Ask AI request failed:", error);
      return { value: { text: "", busy: false }, usage: null, failure: error instanceof Error && error.name === "TimeoutError" ? "timeout" : "network" };
    }
  });
}

const MODELS = () => ({ alt: process.env.ASK_AI_ALT_MODEL, openai: (process.env.UNCOIL_ASK_AI_MODEL ?? process.env.TRACIFY_ASK_AI_MODEL) });
const KEYS = () => ({ alt: altKey() || undefined, openai: altKey() ? undefined : askKey() || undefined });
const isBusy = (failures: string[]) => failures.some((failure) => failure === "rate" || failure === "quota");

/** Anthropic key first, unless the alternate provider is set (then nothing paid is used); otherwise the alternate provider or OpenAI. */
function askModel(spans: AskSpan[], question: string, history: AskTurn[], onText?: (piece: string) => void): Promise<AskResult> {
  return traceOperation("Ask AI", () => askModelOnce(spans, question, history, onText), { streaming: Boolean(onText) });
}

async function askModelOnce(spans: AskSpan[], question: string, history: AskTurn[], onText?: (piece: string) => void): Promise<AskResult> {
  const apiKey = askKey();
  if (apiKey && !altKey() && providerForKey(apiKey) === "anthropic") {
    const claude = await askClaude(apiKey, spans, question, history);
    if (claude.text) return { answer: resolveCitations(claude.text, spans) };
    return { answer: null, busy: claude.busy };
  }
  const prompt = { system: SYSTEM_PROMPT, user: buildUserMessage(spans, question, history), temperature: 0.2, maxOutputTokens: 1500, timeoutMs: 25_000 };
  const result = onText
    ? await streamWithFallback("Ask AI", KEYS(), MODELS(), prompt, onText)
    : await completeWithFallback("Ask AI", KEYS(), MODELS(), prompt);
  if (result.text) return { answer: resolveCitations(result.text, spans) };
  return { answer: null, busy: isBusy(result.failures), usedUp: result.failures.at(-1) === "daily" };
}

function fallbackReply(question: string, spans: AskSpan[], busy: boolean | undefined, usedUp = false) {
  const basic = quickAnswer(question, spans);
  if (basic) return { ...basic, source: "basic" as const };
  const configured = Boolean(askKey() || altKey());
  return {
    answer: usedUp
      ? AI_USED_UP_TODAY_MESSAGE
      : busy
      ? "The AI service is busy right now. Wait a minute and try again, or ask one of the suggested questions."
      : configured
      ? "I couldn't reach the AI service just now. Try again in a moment, or ask one of the suggested questions."
      : "Free-form questions need AI switched on for this workspace. For now I can answer what went wrong, what was slowest, what cost the most, and a short summary.",
    stepIds: [] as string[],
    source: "basic" as const,
  };
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ projectId: string; runId: string }> }) {
  const { projectId, runId } = await params;
  if (!(await isAuthenticated())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json().catch(() => null) as { question?: unknown; history?: unknown; stream?: unknown } | null;
  const question = typeof body?.question === "string" ? body.question.trim() : "";
  if (!question || question.length > MAX_QUESTION_LENGTH) {
    return NextResponse.json({ error: `Questions must be between 1 and ${MAX_QUESTION_LENGTH} characters.` }, { status: 422 });
  }

  const convex = await getAuthedConvexClient();
  // Free projects keep the four ready-made questions; typing your own question is part of Pro.
  const project = await convex.query(api.projects.getProjectById, { projectId: projectId as Id<"projects"> }).catch(() => null);
  const free = (project?.planTier ?? "free") === "free";
  const suggested = (SUGGESTED_QUESTIONS as readonly string[]).includes(question);
  if (project && free && !suggested) {
    return NextResponse.json({ error: "Asking your own questions is part of Pro. The four ready-made questions stay free.", upgrade: true }, { status: 402 });
  }
  const run = await convex.query(api.agentRuns.getByRunIdForViewer, { projectId: projectId as Id<"projects">, runId }).catch(() => null);
  if (!run) return NextResponse.json({ error: "Run not found" }, { status: 404 });

  // Each question can cost real money, so cap them per project: in memory per server, and shared through Redis when set.
  const perMinute = limit("UNCOIL_ASK_AI_PER_MINUTE", 12);
  const perDay = limit("UNCOIL_ASK_AI_PER_DAY", 300);
  const now = Date.now();
  const hits = (recent.get(projectId) ?? []).filter((time) => now - time < 60_000);
  if (hits.length >= perMinute) return NextResponse.json({ error: "Too many questions. Please wait a moment." }, { status: 429 });
  recent.set(projectId, [...hits, now]);
  try {
    const minute = await consumeRateLimit(`uncoil:askai:min:${projectId}`, 1, perMinute, 60);
    const day = await consumeRateLimit(`uncoil:askai:day:${projectId}:${new Date(now).toISOString().slice(0, 10)}`, 1, perDay, 86_400);
    if (!minute.allowed || !day.allowed) return NextResponse.json({ error: !day.allowed ? "This project has reached today's Ask AI limit." : "Too many questions. Please wait a moment." }, { status: 429 });
  } catch {
    // Redis is optional; the in-memory guard stays active.
  }

  let spans: AskSpan[];
  try {
    spans = (await getSpansForRun(runId, projectId)) as AskSpan[];
  } catch (error) {
    console.error("Ask AI could not read spans:", error);
    return NextResponse.json({ error: "Step data is temporarily unavailable." }, { status: 503 });
  }

  const history = sanitizeHistory(body?.history);
  if (free) {
    const basic = quickAnswer(question, spans);
    const reply = { ...(basic ?? { answer: "Nothing to report for this trace yet.", stepIds: [] as string[] }), source: "basic" as const };
    if (body?.stream === true) return new Response(`${JSON.stringify({ done: reply })}\n`, { headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store" } });
    return NextResponse.json(reply);
  }

  const { own, stop } = await openOwnConnection(convex, projectId);
  if (stop) return stop;
  if (own) {
    const answer = await askOwnModel("Ask AI", own, { system: SYSTEM_PROMPT, user: buildUserMessage(spans, question, history) });
    const basic = answer.text ? null : quickAnswer(question, spans);
    const reply = answer.text
      ? { ...resolveCitations(answer.text, spans), source: "ai" as const }
      : { ...(basic ?? { answer: answer.error ?? "", stepIds: [] as string[] }), source: "basic" as const };
    if (body?.stream === true) return new Response(`${JSON.stringify({ done: reply })}\n`, { headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store" } });
    return NextResponse.json(reply);
  }

  // The panel asks for a stream: pieces of the answer arrive as they are written, then one final message with the step links.
  if (body?.stream === true) {
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const send = (line: unknown) => controller.enqueue(encoder.encode(`${JSON.stringify(line)}\n`));
        try {
          const { answer: ai, busy, usedUp } = await askModel(spans, question, history, (piece) => send({ delta: piece }));
          send({ done: ai ? { ...ai, source: "ai" } : fallbackReply(question, spans, busy, usedUp) });
        } catch (error) {
          console.error("Ask AI stream failed:", error instanceof Error ? error.name : "unknown");
          send({ done: fallbackReply(question, spans, false) });
        }
        controller.close();
      },
    });
    return new Response(stream, { headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store, no-transform", "x-accel-buffering": "no" } });
  }

  const { answer: ai, busy, usedUp } = await askModel(spans, question, history);
  if (ai) return NextResponse.json({ ...ai, source: "ai" });
  return NextResponse.json(fallbackReply(question, spans, busy, usedUp));
}
