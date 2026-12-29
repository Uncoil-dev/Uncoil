import { convexTest } from "convex-test";
import { afterEach, expect, test, vi } from "vitest";
import authSchema from "./betterAuth/schema";
import schema from "./schema";
import { CALLER_HEADER, signCaller, VISITOR_HEADER } from "../src/lib/caller-address";

vi.hoisted(() => { Object.assign(process.env, { NODE_ENV: "production", TEST: "", BETTER_AUTH_API_KEY: "test" }); });
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

test("the bot check counts each visitor apart, and by an address the visitor cannot choose", async () => {
  vi.stubEnv("BETTER_AUTH_SECRET", "test-secret-".padEnd(40, "x"));
  vi.stubEnv("SITE_URL", "https://eu.cloud.uncoil.dev");
  vi.stubEnv("EVALUATION_INTERNAL_SECRET", "shared");
  const checked: unknown[] = [];
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    const body = input instanceof Request ? await input.clone().text() : String(init?.body ?? "");
    if (url.includes("/security/check")) checked.push((JSON.parse(body) as { ip: unknown }).ip);
    return Response.json({ action: "allow" });
  });
  const t = convexTest(schema, import.meta.glob("./**/*.ts"));
  t.registerComponent("betterAuth", authSchema, import.meta.glob("./betterAuth/**/*.ts"));
  /** Our web server calls from one address, 198.51.100.1, for every visitor. */
  const seen = async (headers: Record<string, string>) => {
    checked.length = 0;
    await t.fetch("/api/auth/request-password-reset", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "https://eu.cloud.uncoil.dev", "cf-connecting-ip": "198.51.100.1", "x-better-auth-forwarded-host": "eu.cloud.uncoil.dev", "x-better-auth-forwarded-proto": "https", ...headers },
      body: JSON.stringify({ email: "nobody@example.com" }),
    });
    expect(checked.length).toBeGreaterThan(0);
    return [...new Set(checked)];
  };
  expect(await seen({ [CALLER_HEADER]: await signCaller("203.0.113.5", "shared") })).toEqual(["203.0.113.5"]);
  expect(await seen({ [CALLER_HEADER]: await signCaller("203.0.113.6", "shared") })).toEqual(["203.0.113.6"]);
  // Signed with another secret, too old, or written straight into the headers we read.
  expect(await seen({ [CALLER_HEADER]: await signCaller("203.0.113.7", "other") })).toEqual(["198.51.100.1"]);
  expect(await seen({ [CALLER_HEADER]: await signCaller("203.0.113.7", "shared", 0) })).toEqual(["198.51.100.1"]);
  expect(await seen({ [VISITOR_HEADER]: "203.0.113.7", "x-forwarded-for": "203.0.113.7", "x-real-ip": "203.0.113.7" })).toEqual(["198.51.100.1"]);
}, 60_000);
