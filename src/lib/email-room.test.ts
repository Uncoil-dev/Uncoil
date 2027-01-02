import { afterEach, beforeEach, expect, it, vi } from "vitest";

const claimed = vi.hoisted(() => new Set<string>());
vi.mock("@/lib/redis-cache", () => ({
  claimOnce: async (key: string) => !claimed.has(key) && Boolean(claimed.add(key)),
  releaseClaim: async (key: string) => { claimed.delete(key); },
}));
vi.mock("@/lib/crash-report", () => ({ CRASH_DIGEST_TO: "owner@example.com" }));

const { readEmailsLeft, warnWhenLow } = await import("./email-room");

let used: number;
let sendStatus: number;
let calls: string[];

beforeEach(() => {
  claimed.clear();
  calls = [];
  used = 100;
  sendStatus = 200;
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("RESEND_API_KEY", "re_test");
  vi.stubEnv("BREVO_API_KEY", "");
  vi.stubGlobal("fetch", async (url: string) => {
    calls.push(url);
    if (url.endsWith("/usage")) return Response.json({ emails: { daily: { used, limit: 100 }, monthly: { used, limit: 3000 } } });
    return Response.json({}, { status: sendStatus });
  });
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

it("asks the providers once a minute, however many visitors open the page", async () => {
  expect(await Promise.all([readEmailsLeft(0), readEmailsLeft(10), readEmailsLeft(59_000)])).toEqual([0, 0, 0]);
  expect(calls).toHaveLength(1);
  used = 30;
  expect(await readEmailsLeft(60_000)).toBe(70);
});

it("warns the owner once while emails run low, and tries again when the warning did not go out", async () => {
  await warnWhenLow(100);
  await warnWhenLow(null);
  expect(calls).toEqual([]);
  vi.spyOn(console, "error").mockImplementation(() => {});
  sendStatus = 422;
  await warnWhenLow(99);
  sendStatus = 200;
  await warnWhenLow(98);
  await warnWhenLow(97);
  expect(calls).toHaveLength(2);
});
