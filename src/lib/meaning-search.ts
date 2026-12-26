/**
 * Meaning search: find traces whose opening message means the same as a plain-language query
 * ("angry customer asking for a human"), even when no word matches. Texts are turned into
 * embeddings (OpenAI text-embedding-3-small, shortened to 256 numbers) and ranked by cosine
 * similarity. Embeddings of trace texts are cached by content hash, so a repeat search only
 * pays for the query itself.
 */
import { createHash } from "node:crypto";
import type { AiCall } from "./ai-cost.ts";
import { SELF_HOSTED_TIER } from "./self-hosted.ts";

export const EMBEDDING_MODEL = "text-embedding-3-small";
export const EMBEDDING_DIMENSIONS = 256;
/** List price of text-embedding-3-small: $0.02 per million input tokens. */
export const EMBEDDING_USD_PER_M_TOKENS = 0.02;
/** How many of the newest matching traces one search compares against. */
export const MEANING_CANDIDATES = 300;
/** Each trace text is cut to this many characters (about 250 tokens). */
export const CANDIDATE_CHARS = 1000;
/** Results below this similarity are dropped as unrelated. */
export const MIN_SIMILARITY = 0.2;
const BATCH = 256;

/** Searches per project per UTC day: Free projects get a small daily allowance, paid plans a larger one, and a self-hosted copy pays for its own. */
export function meaningSearchesPerDay(planTier: string | undefined) {
  if (planTier === SELF_HOSTED_TIER) return Number.MAX_SAFE_INTEGER;
  return (planTier ?? "free") === "free" ? 20 : 200;
}

/**
 * Cautious token count for the shared daily budget: about four ASCII characters per token, and one token
 * for every other character (Chinese, Japanese, emoji), which is the worst case for those scripts.
 */
export function estimateTokens(texts: string[]) {
  return texts.reduce((sum, text) => {
    const other = text.replace(/[\x00-\x7f]/g, "").length;
    return sum + Math.ceil((text.length - other) / 4) + other;
  }, 0);
}

export function embeddingCostUsd(tokens: number) {
  return (tokens / 1_000_000) * EMBEDDING_USD_PER_M_TOKENS;
}

/** The text that stands for a trace: its first input, whitespace collapsed and cut to a fixed length. */
export function candidateText(input: string) {
  return input.replace(/\s+/g, " ").trim().slice(0, CANDIDATE_CHARS);
}

export function textKey(text: string) {
  return `uncoil:emb:v1:${createHash("sha256").update(`${EMBEDDING_MODEL}:${EMBEDDING_DIMENSIONS}:${text}`).digest("hex")}`;
}

export function encodeVector(vector: number[]) {
  return Buffer.from(new Float32Array(vector).buffer).toString("base64");
}

export function decodeVector(value: string) {
  const bytes = Buffer.from(value, "base64");
  return Array.from(new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4));
}

export function cosine(a: number[], b: number[]) {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

/** Ranks items by similarity to the query, best first, dropping weak matches. */
export function rankByMeaning<T extends { vector: number[] }>(query: number[], items: T[], top = 20) {
  return items
    .map((item) => ({ item, score: cosine(query, item.vector) }))
    .filter((entry) => entry.score >= MIN_SIMILARITY)
    .sort((a, b) => b.score - a.score)
    .slice(0, top);
}

/** The embedding work for some texts as one planned call, for the AI budget. */
export function embeddingCall(texts: string[]): AiCall {
  return { model: EMBEDDING_MODEL, input: texts, maxOutputTokens: 0, price: { inputPerM: EMBEDDING_USD_PER_M_TOKENS, outputPerM: 0 } };
}

/** Calls the OpenAI embeddings endpoint in batches. Returns one vector per text, in order, and the tokens billed when every batch reported them. */
export async function embedTexts(apiKey: string, texts: string[], fetchImpl: typeof fetch = fetch): Promise<{ vectors: number[][]; usage: { inputTokens?: number; outputTokens: number } }> {
  const vectors: number[][] = [];
  let inputTokens: number | undefined = 0;
  for (let start = 0; start < texts.length; start += BATCH) {
    const input = texts.slice(start, start + BATCH);
    const response = await fetchImpl("https://api.openai.com/v1/embeddings", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({ model: EMBEDDING_MODEL, dimensions: EMBEDDING_DIMENSIONS, input }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) throw Object.assign(new Error(`Embedding request failed: ${response.status}`), { status: response.status });
    const data = (await response.json()) as { data?: Array<{ index: number; embedding: number[] }>; usage?: { prompt_tokens?: number } };
    inputTokens = inputTokens === undefined || typeof data.usage?.prompt_tokens !== "number" ? undefined : inputTokens + data.usage.prompt_tokens;
    const rows = [...(data.data ?? [])].sort((a, b) => a.index - b.index);
    if (rows.length !== input.length || rows.some((row) => row.embedding?.length !== EMBEDDING_DIMENSIONS || !row.embedding.every(Number.isFinite))) {
      throw new Error("Embedding response was incomplete");
    }
    vectors.push(...rows.map((row) => row.embedding));
  }
  return { vectors, usage: { inputTokens, outputTokens: 0 } };
}
