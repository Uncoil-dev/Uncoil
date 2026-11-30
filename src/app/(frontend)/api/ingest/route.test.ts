import assert from "node:assert/strict";
import { register } from "node:module";
import test from "node:test";

// Stubs the external services so the route's own body checks run unchanged.
const stubs: Record<string, string> = {
  "next/server": `export {};`,
  "convex/_generated/api": `export const api = { projects: { getProjectByApiKey: "getProjectByApiKey", isApiKeyPaused: "isApiKeyPaused" } };`,
  "convex/modelPricing": `export const resolveCostUsd = () => 0;`,
  "@/lib/convex": `export const getConvexClient = () => ({ query: async () => null, mutation: async () => null });`,
  "@/lib/inngest": `export const inngest = { send: async () => undefined };`,
  "@/lib/crash-report": `export const reportHandledError = () => undefined;`,
  "@/lib/span-pipeline": `export const persistSpan = async () => undefined;`,
  "@/lib/redis-cache": `export const consumeRateLimit = async () => ({ allowed: true, remaining: 100, retryAfterSeconds: 0 });`,
  "@/lib/plan-limits-server": `export const planLimitResponse = async () => null; export const recordRateLimitStrike = async () => undefined;`,
};
const srcRoot = new URL("../../../../", import.meta.url).href;
const hooks = `
  const stubs = ${JSON.stringify(stubs)};
  export async function resolve(specifier, context, next) {
    if (specifier in stubs) {
      return { url: "data:text/javascript," + encodeURIComponent(stubs[specifier]), shortCircuit: true };
    }
    if (specifier.startsWith("@/")) return next(${JSON.stringify(srcRoot)} + specifier.slice(2) + ".ts", context);
    return next(specifier, context);
  }`;
register("data:text/javascript," + encodeURIComponent(hooks));

process.env.UNCOIL_API_KEY_HASH_SECRET = "test-secret";
const { POST } = await import("./route.ts");

test("a JSON body that is not an object gets a 422 instead of a server error", async () => {
  for (const rawBody of ["null", "[]", "42", '"text"']) {
    const request = new Request("https://uncoil.test/api/ingest", {
      method: "POST",
      headers: { authorization: "Bearer uncoil_sk_live_eu_test", "content-type": "application/json" },
      body: rawBody,
    });
    const response = await POST(request as never);
    assert.equal(response.status, 422, rawBody);
    assert.match((await response.json()).error, /JSON object/);
  }
});
