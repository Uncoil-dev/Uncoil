import { NextRequest, NextResponse } from "next/server";
import { ASSISTANT_SYSTEM_PROMPT, fallbackAssistantAnswer, getAssistantContext, type AssistantCitation } from "@/lib/site-assistant";
import { startAi } from "@/lib/free-ai";
import { hostedKey } from "@/lib/hosted-keys";
import { chainCalls, completeWithFallback } from "@/lib/llm-chain";
import { consumeRateLimit } from "@/lib/redis-cache";
import { getClientIp } from "@/lib/client-ip";

const recentRequests = new Map<string, number[]>();
const localDailyUsage = new Map<string, number>();

function configuredLimit(name: string, fallback: number, minimum: number, maximum: number) {
  const value = Number((process.env[name] ?? process.env[name.replace("UNCOIL_", "TRACIFY_")]) ?? fallback);
  return Number.isFinite(value) ? Math.min(maximum, Math.max(minimum, Math.floor(value))) : fallback;
}

function allowedCitation(href: string) {
  return href.startsWith("/") && !href.startsWith("//") && !href.includes("javascript:");
}

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null) as { message?: unknown; conversationId?: unknown; pagePath?: unknown } | null;
  const message = typeof body?.message === "string" ? body.message.trim() : "";
  if (!message || message.length > 2000) return NextResponse.json({ error: "Message must be between 1 and 2,000 characters." }, { status: 422 });

  const ip = getClientIp(request.headers, "anonymous");
  const now = Date.now();
  const perMinuteLimit = configuredLimit("UNCOIL_ASSISTANT_REQUESTS_PER_MINUTE", 5, 1, 60);
  const dailyLimit = configuredLimit("UNCOIL_ASSISTANT_REQUESTS_PER_DAY", 100, 1, 10_000);
  const recent = (recentRequests.get(ip) ?? []).filter((timestamp) => now - timestamp < 60_000);
  if (recent.length >= perMinuteLimit) return NextResponse.json({ error: "Please wait a moment before sending another question." }, { status: 429 });
  recentRequests.set(ip, [...recent, now]);
  const dayKey = new Date(now).toISOString().slice(0, 10);
  const localKey = `${dayKey}:global`;
  const localCount = localDailyUsage.get(localKey) ?? 0;
  if (localCount >= dailyLimit) return NextResponse.json({ error: "The assistant has reached today's usage limit. Please try again tomorrow." }, { status: 429 });
  localDailyUsage.set(localKey, localCount + 1);
  try {
    const ipQuota = await consumeRateLimit(`uncoil:assistant:ip:${ip}`, 1, perMinuteLimit, 60);
    if (!ipQuota.allowed) return NextResponse.json({ error: "Please wait a moment before sending another question." }, { status: 429 });
    const dailyQuota = await consumeRateLimit(`uncoil:assistant:global:${dayKey}`, 1, dailyLimit, 86_400);
    if (!dailyQuota.allowed) return NextResponse.json({ error: "The assistant has reached today's usage limit. Please try again tomorrow." }, { status: 429 });
  } catch {
    // Redis is optional in local development; the in-memory guard remains active.
  }

  const context = getAssistantContext(message);
  const fallback = fallbackAssistantAnswer(message);
  let answer = fallback.answer;
  let citations: AssistantCitation[] = fallback.citations;
  const openaiKey = hostedKey("UNCOIL_ASSISTANT_OPENAI_API_KEY", "TRACIFY_ASSISTANT_OPENAI_API_KEY", "OPENAI_API_KEY") ?? "";
  // Low reasoning still spends tokens thinking, so the cap needs headroom or the answer comes back empty.
  const maxCompletionTokens = configuredLimit("UNCOIL_ASSISTANT_MAX_COMPLETION_TOKENS", 800, 200, 1500);

  const keys = { openai: openaiKey };
  const models = { openai: (process.env.UNCOIL_ASSISTANT_MODEL ?? process.env.TRACIFY_ASSISTANT_MODEL) };
  const prompt = { system: ASSISTANT_SYSTEM_PROMPT, user: `Public context:\n${context.map((entry) => `${entry.title}: ${entry.text}`).join("\n")}\n\nVisitor message: ${message}`, temperature: 0.4, maxOutputTokens: maxCompletionTokens, timeoutMs: 15_000 };
  // When the month's AI budget is used up, the visitor gets the built-in answer.
  const ai = openaiKey ? await startAi({ site: true, calls: chainCalls(keys, models, prompt) }) : null;

  if (ai?.ok) {
    const result = await ai.run(() => completeWithFallback("Site assistant", keys, models, prompt), (reply) => reply.text.length > 0);
    if (result.text) {
      answer = result.text;
      citations = fallback.offTopic ? [] : context.map((entry) => ({ title: entry.title, href: entry.href }));
    } else if (result.failures.some((failure) => failure === "rate")) {
      answer = "I'm a bit busy right now. Give me a minute and ask again, or the docs will have it in the meantime.";
      citations = [{ title: "Browse the docs", href: "/docs" }];
    }
  }

  const safeCitations = citations.filter((citation) => allowedCitation(citation.href)).slice(0, 4);
  const conversationId = typeof body?.conversationId === "string" && body.conversationId.length < 100 ? body.conversationId : crypto.randomUUID();
  return NextResponse.json({ answer, citations: safeCitations, conversationId });
}
