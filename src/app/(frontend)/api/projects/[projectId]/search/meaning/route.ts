import type { Id } from "convex/_generated/dataModel";
import { api } from "convex/_generated/api";
import { NextResponse, type NextRequest } from "next/server";
import { getAuthedConvexClient } from "@/lib/convex-server";
import { reportHandledError } from "@/lib/crash-report";
import { meterRequest } from "@/lib/ai-meter";
import { AI_DOWN_MESSAGE } from "@/lib/ai-answer";
import { startAi } from "@/lib/free-ai";
import { MEANING_SEARCH_ON } from "@/lib/hosted-ai";
import { hostedKey } from "@/lib/hosted-keys";
import {
  candidateText, decodeVector, embeddingCall, embeddingCostUsd, embedTexts, EMBEDDING_MODEL, encodeVector, estimateTokens,
  MEANING_CANDIDATES, meaningSearchesPerDay, rankByMeaning, textKey,
} from "@/lib/meaning-search";
import { providerForKey } from "@/lib/openai-chat";
import { denyProjectAccess } from "@/lib/project-route-access";
import { consumeRateLimit, getStrings, returnRateLimit, setStrings } from "@/lib/redis-cache";
import { resolveTraceFlowFilters, traceTopicInputs } from "@/lib/tinybird";
import { parseTraceFilters } from "@/lib/trace-filters";

export const maxDuration = 30;

const MAX_QUERY = 300;
const CACHE_TTL_SECONDS = 30 * 86_400;
/** Counters kept in memory only when Redis is not configured (local development), so the caps still hold there. */
const local = new Map<string, number>();
class CounterUnavailable extends Error {}

/** The hosted embeddings key: a dedicated one, else the OpenAI key. Anthropic keys have no embeddings endpoint. */
function embeddingKey() {
  const key = hostedKey("UNCOIL_EMBEDDINGS_API_KEY", "OPENAI_API_KEY") ?? "";
  return key && providerForKey(key) === "openai" ? key : "";
}

/** Shared budget of embedded tokens per UTC day across all projects. The default (5M) costs at most $0.10 a day. */
function tokensPerDay() {
  const value = Number(process.env.UNCOIL_MEANING_SEARCH_TOKENS_PER_DAY ?? 5_000_000);
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : 5_000_000;
}

async function take(key: string, amount: number, limit: number) {
  if (process.env.REDIS_URL) {
    try {
      return (await consumeRateLimit(key, amount, limit, 86_400)).allowed;
    } catch {
      // A shared counter that cannot be read must not turn into a per-server one: refuse instead of spending.
      throw new CounterUnavailable();
    }
  }
  const day = key.slice(-10);
  for (const old of local.keys()) if (!old.endsWith(day)) local.delete(old);
  const used = (local.get(key) ?? 0) + amount;
  local.set(key, used);
  return used <= limit;
}

/** A search that got no answer does not count against the project's day. */
async function giveBack(key: string) {
  if (process.env.REDIS_URL) await returnRateLimit(key, 1).catch(() => {});
  else local.set(key, Math.max(0, (local.get(key) ?? 0) - 1));
}

/**
 * Ranks the newest traces matching the Tracing filters by how close their first message is in meaning to
 * `meaning`. Runs on Uncoil's embeddings key with a daily search allowance per project and a shared token budget.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const denied = await denyProjectAccess(request, projectId);
  if (denied) return denied;
  if (!MEANING_SEARCH_ON) return NextResponse.json({ error: "Search by meaning isn't available right now. Word search still works." }, { status: 404 });

  const query = (request.nextUrl.searchParams.get("meaning") ?? "").replace(/\s+/g, " ").trim();
  if (!query || query.length > MAX_QUERY) return NextResponse.json({ error: `Describe what you are looking for in 1 to ${MAX_QUERY} characters.` }, { status: 422 });
  const apiKey = embeddingKey();
  if (!apiKey) return NextResponse.json({ error: `${AI_DOWN_MESSAGE} Word search still works.` }, { status: 503 });

  try {
    const convex = await getAuthedConvexClient();
    const project = await convex.query(api.projects.getProjectById, { projectId: projectId as Id<"projects"> });
    const perDay = meaningSearchesPerDay(project?.planTier);
    const day = new Date().toISOString().slice(0, 10);
    const dayKey = `uncoil:meaning:day:${projectId}:${day}`;
    if (!(await take(dayKey, 1, perDay))) {
      return NextResponse.json({ error: `This project has used today's ${perDay} searches by meaning. Word search still works, and the count resets at midnight UTC.`, limit: perDay }, { status: 429 });
    }

    const filters = await resolveTraceFlowFilters(projectId, parseTraceFilters(request.nextUrl.searchParams));
    const { traces } = await traceTopicInputs(projectId, filters);
    const candidates = traces
      .map((trace) => ({ ...trace, text: candidateText(trace.input) }))
      .filter((trace) => trace.text)
      .slice(0, MEANING_CANDIDATES);

    const texts = [...new Set([query, ...candidates.map((trace) => trace.text)])];
    const keys = texts.map(textKey);
    const cached = await getStrings(keys);
    const missing = texts.filter((_, i) => !cached[i]);
    const tokens = estimateTokens(missing);
    if (!(await take(`uncoil:meaning:tokens:${day}`, tokens, tokensPerDay()))) {
      return NextResponse.json({ error: "Search by meaning is busy today. Try again tomorrow, or use word search." }, { status: 429 });
    }
    let fresh: number[][] = [];
    if (missing.length) {
      const ai = await startAi({ convex, projectId, calls: [embeddingCall(missing)] });
      if (!ai.ok) return NextResponse.json({ error: ai.reason === "budget" || ai.reason === "account" ? "Search by meaning is paused until the 1st: this month's AI budget on our key is used up. Word search still works." : ai.error }, { status: ai.status });
      const embedded = await ai.run(() => meterRequest(EMBEDDING_MODEL, () => embedTexts(apiKey, missing)), () => true).catch(async (error) => {
        await reportHandledError("GET /api/projects/[projectId]/search/meaning", error);
        return null;
      });
      if (!embedded) {
        await giveBack(dayKey);
        return NextResponse.json({ error: `${AI_DOWN_MESSAGE} Word search still works.` }, { status: 503 });
      }
      fresh = embedded.vectors;
    }
    const vectors = new Map<string, number[]>();
    texts.forEach((text, i) => { if (cached[i]) vectors.set(text, decodeVector(cached[i]!)); });
    missing.forEach((text, i) => vectors.set(text, fresh[i]));
    await setStrings(missing.map((text, i) => [textKey(text), encodeVector(fresh[i])]), CACHE_TTL_SECONDS);

    const ranked = rankByMeaning(vectors.get(query)!, candidates.map((trace) => ({ ...trace, vector: vectors.get(trace.text)! })));
    return NextResponse.json({
      results: ranked.map(({ item, score }) => ({ runId: item.runId, input: item.text, hasError: item.hasError, score: Math.round(score * 1000) / 1000 })),
      searched: candidates.length,
      costUsd: embeddingCostUsd(tokens),
      limit: perDay,
    });
  } catch (error) {
    if (error instanceof CounterUnavailable) return NextResponse.json({ error: "Search by meaning is paused for a moment. Word search still works." }, { status: 503 });
    await reportHandledError("GET /api/projects/[projectId]/search/meaning", error);
    return NextResponse.json({ error: "Search by meaning is unavailable right now. Try again in a moment." }, { status: 503 });
  }
}
