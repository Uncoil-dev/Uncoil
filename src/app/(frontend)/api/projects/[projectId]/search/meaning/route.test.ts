import assert from "node:assert/strict";
import { register } from "node:module";
import test, { beforeEach } from "node:test";

// The route runs with the real ranking, vector encoding and filter parsing. Only external services
// (session, Convex, ClickHouse, Redis, the embeddings API) are stubbed.
const stubs: Record<string, string> = {
  "next/server": `export const NextResponse = { json: (body, init) => ({ body, status: init?.status ?? 200 }) };`,
  "convex/_generated/api": `export const api = { projects: { getProjectById: "getProjectById" }, evaluators: { startAi: "startAi" }, freeAiBudget: { settle: "settle" } };`,
  "@/lib/auth-server": `export const isAuthenticated = async () => true;`,
  "@/lib/convex-server": `export const getAuthedConvexClient = async () => ({ query: async () => globalThis.__meaning.project, mutation: async () => globalThis.__meaning.grant });`,
  "./convex.ts": `export const getConvexClient = () => ({ mutation: async (_name, args) => { globalThis.__meaning.settled.push(args); } });`,
  "@/lib/hosted-ai": `export let MEANING_SEARCH_ON = true; export const setMeaningSearch = (on) => { MEANING_SEARCH_ON = on; };`,
  "@/lib/hosted-keys": `export const hostedKey = () => process.env.OPENAI_API_KEY?.startsWith("sk-ant-") ? undefined : process.env.OPENAI_API_KEY;`,
  "@/lib/crash-report": `export const reportHandledError = async () => undefined;`,
  "@/lib/tinybird": `
    export const FACET_KEYS = ["traceName"];
    export const resolveTraceFlowFilters = async (_id, filters) => filters;
    export const traceTopicInputs = async () => ({ total: globalThis.__meaning.traces.length, traces: globalThis.__meaning.traces });`,
  "@/lib/redis-cache": `
    const s = () => globalThis.__meaning;
    export const consumeRateLimit = async (key, amount, limit) => { if (s().redisDown) throw new Error("down"); const used = (s().counters.get(key) ?? 0) + amount; s().counters.set(key, used); return { allowed: used <= limit }; };
    export const returnRateLimit = async (key, amount) => { s().counters.set(key, s().counters.get(key) - amount); };
    export const getStrings = async (keys) => keys.map((key) => s().cache.get(key) ?? null);
    export const setStrings = async (entries) => { for (const [key, value] of entries) s().cache.set(key, value); };`,
};
const srcRoot = new URL("../../../../../../../", import.meta.url).href;
const hooks = `
  const stubs = ${JSON.stringify(stubs)};
  export async function resolve(specifier, context, next) {
    if (specifier in stubs) return { url: "data:text/javascript," + encodeURIComponent(stubs[specifier]), shortCircuit: true };
    if (specifier.startsWith("@/")) return next(${JSON.stringify(srcRoot)} + specifier.slice(2) + ".ts", context);
    if (/^\\.\\.?\\//.test(specifier) && !/\\.[a-z]+$/.test(specifier) && context.parentURL?.endsWith(".ts")) return next(specifier + ".ts", context);
    return next(specifier, context);
  }`;
register("data:text/javascript," + encodeURIComponent(hooks));

type State = { project: unknown; traces: Array<{ runId: string; input: string; hasError: boolean }>; counters: Map<string, number>; cache: Map<string, string>; embedded: string[][]; redisDown?: boolean; refuses?: boolean; grant: unknown; settled: Array<{ holdId: string; microUsd: number }> };
const g = globalThis as unknown as { __meaning: State };
const { GET } = await import("./route.ts");

// A stand-in embedding model: each text points along the "theme" it talks about, so texts with no shared
// words can still be close in meaning.
const THEMES: Array<[RegExp, number]> = [[/human|person|agent|furious|angry|ridiculous/i, 0], [/refund|money back/i, 1], [/weather|forecast/i, 2]];
function fakeVector(text: string) {
  const vector = Array.from({ length: 256 }, () => 0.01);
  for (const [pattern, axis] of THEMES) if (pattern.test(text)) vector[axis] = 1;
  return vector;
}
globalThis.fetch = (async (_url: string, init: RequestInit) => {
  const input = JSON.parse(String(init.body)).input as string[];
  g.__meaning.embedded.push(input);
  if (g.__meaning.refuses) return new Response("{}", { status: 429 });
  return new Response(JSON.stringify({ data: input.map((text, index) => ({ index, embedding: fakeVector(text) })).reverse() }));
}) as typeof fetch;

const call = (meaning: string) =>
  GET({ nextUrl: new URL(`http://localhost/api/projects/p1/search/meaning?meaning=${encodeURIComponent(meaning)}`), cookies: { getAll: () => [] } } as never, { params: Promise.resolve({ projectId: "p1" }) }) as unknown as Promise<{ body: Record<string, unknown>; status: number }>;

beforeEach(() => {
  process.env.OPENAI_API_KEY = "sk-test";
  process.env.REDIS_URL = "redis://test";
  g.__meaning = {
    project: { _id: "p1", planTier: "free" },
    traces: [
      { runId: "weather", input: "What's the forecast for Oslo?", hasError: false },
      { runId: "escalate", input: "This is ridiculous, let me talk to a real person NOW", hasError: true },
      { runId: "refund", input: "I want my money back for order 12", hasError: false },
    ],
    counters: new Map(),
    cache: new Map(),
    embedded: [],
    grant: { ok: true, free: false, holdId: null },
    settled: [],
  };
});

test("finds the trace that means the query even with no shared words, and leaves unrelated ones out", async () => {
  const { status, body } = await call("angry customer asking for a human");
  assert.equal(status, 200);
  assert.deepEqual((body.results as Array<{ runId: string }>).map((result) => result.runId), ["escalate"]);
  assert.equal(body.searched, 3);
  assert.ok((body.costUsd as number) > 0);
});

test("a repeat search reuses stored embeddings and costs nothing", async () => {
  await call("angry customer asking for a human");
  const again = await call("angry customer asking for a human");
  assert.equal(g.__meaning.embedded.length, 1);
  assert.equal(again.body.costUsd, 0);
  assert.deepEqual((again.body.results as Array<{ runId: string }>).map((result) => result.runId), ["escalate"]);
});

test("Free projects stop at the daily allowance before any paid call", async () => {
  g.__meaning.counters.set(`uncoil:meaning:day:p1:${new Date().toISOString().slice(0, 10)}`, 20);
  const { status } = await call("refund request");
  assert.equal(status, 429);
  assert.equal(g.__meaning.embedded.length, 0);
});

test("the shared token budget stops new embedding calls", async () => {
  process.env.UNCOIL_MEANING_SEARCH_TOKENS_PER_DAY = "5";
  try {
    const { status } = await call("refund request");
    assert.equal(status, 429);
    assert.equal(g.__meaning.embedded.length, 0);
  } finally {
    delete process.env.UNCOIL_MEANING_SEARCH_TOKENS_PER_DAY;
  }
});

test("makes no embedding call when the shared budget for free AI is used up, and says word search still works", async () => {
  g.__meaning.grant = { ok: false, reason: "budget" };
  const { status, body } = await call("refund request");
  assert.equal(status, 429);
  assert.match(String(body.error), /paused until the 1st.*Word search still works/);
  assert.equal(g.__meaning.embedded.length, 0);
});

test("books what the embedding call cost in the shared budget for free AI", async () => {
  g.__meaning.grant = { ok: true, free: true, holdId: "h1" };
  await call("refund request");
  assert.equal(g.__meaning.settled.length, 1);
  assert.equal(g.__meaning.settled[0].holdId, "h1");
  assert.ok(g.__meaning.settled[0].microUsd > 0);
});

test("a search the AI service refuses uses up none of the day's searches or the budget, and says whose problem it is", async () => {
  g.__meaning.refuses = true;
  g.__meaning.grant = { ok: true, free: true, holdId: "h1" };
  const { status, body } = await call("refund request");
  assert.equal(status, 503);
  assert.match(String(body.error), /problem on our side, not your limit.*Word search still works/);
  assert.equal([...g.__meaning.counters].find(([key]) => key.includes(":day:p1:"))![1], 0);
  assert.equal(g.__meaning.settled[0].microUsd, 0);
});

test("without an OpenAI key the search says it is off instead of calling out", async () => {
  process.env.OPENAI_API_KEY = "sk-ant-only-anthropic";
  const { status } = await call("refund request");
  assert.equal(status, 503);
  assert.equal(g.__meaning.embedded.length, 0);
});

test("when the shared counter cannot be reached the search is refused, not run uncapped", async () => {
  g.__meaning.redisDown = true;
  const { status } = await call("refund request");
  assert.equal(status, 503);
  assert.equal(g.__meaning.embedded.length, 0);
});

test("while it is switched off nothing is counted or sent", async () => {
  const stub: string = "@/lib/hosted-ai";
  const { setMeaningSearch } = await import(stub) as unknown as { setMeaningSearch: (on: boolean) => void };
  setMeaningSearch(false);
  try {
    const { status, body } = await call("angry customer asking for a human");
    assert.equal(status, 404);
    assert.match(String(body.error), /Word search still works/);
    assert.deepEqual([g.__meaning.embedded.length, g.__meaning.counters.size], [0, 0]);
  } finally { setMeaningSearch(true); }
});
