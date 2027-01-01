import { convexTest } from "convex-test";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { internal } from "./_generated/api";
import schema from "./schema";
const modules = import.meta.glob("./**/*.ts");

let app: () => Response;
let mailWorks = true;
let subjects: string[] = [];
let texts: string[] = [];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "Date"] });
  vi.stubEnv("RESEND_API_KEY", "test-key");
  vi.stubEnv("BREVO_API_KEY", "");
  vi.stubEnv("UNCOIL_ABUSE_ALERT_EMAIL", "ops@example.com");
  vi.stubEnv("SITE_URL", "https://eu.cloud.uncoil.dev");
  vi.spyOn(console, "error").mockImplementation(() => {});
  [app, mailWorks, subjects, texts] = [() => Response.json({ ok: true }), true, [], []];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (url.startsWith("https://eu.cloud.uncoil.dev/")) return app();
    if (url.startsWith("https://www.uncoil.dev/")) return new Response("<html>");
    if (!mailWorks) return new Response("{}", { status: 500 });
    const mail = JSON.parse(String(init?.body));
    subjects.push(mail.subject);
    texts.push(mail.text);
    return new Response("{}");
  }));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

const check = async (t: ReturnType<typeof convexTest>) => {
  const run = t.action(internal.siteWatch.check, {});
  await vi.advanceTimersByTimeAsync(61_000);
  await run;
};
const broken = () => Response.json({ dependencies: { convex: { ok: true }, redis: { ok: false } } }, { status: 503 });

test("one email when a site goes down, one when it is back", async () => {
  const t = convexTest(schema, modules);
  await check(t);
  expect(subjects).toEqual([]);

  app = broken;
  await check(t);
  await check(t);
  expect(subjects).toEqual(["eu.cloud.uncoil.dev is down"]);
  expect(texts[0]).toContain("answered 503. Not working: redis.");

  app = () => Response.json({ ok: true });
  await check(t);
  await check(t);
  expect(subjects).toEqual(["eu.cloud.uncoil.dev is down", "eu.cloud.uncoil.dev is back"]);
});

test("a short restart sends nothing", async () => {
  let calls = 0;
  app = () => { calls += 1; if (calls === 1) throw new TypeError("connection refused"); return Response.json({ ok: true }); };
  await check(convexTest(schema, modules));
  expect(calls).toBe(2);
  expect(subjects).toEqual([]);
});

test("a failed email is tried again at the next check", async () => {
  const t = convexTest(schema, modules);
  app = broken;
  mailWorks = false;
  await check(t);
  mailWorks = true;
  await check(t);
  expect(subjects).toEqual(["eu.cloud.uncoil.dev is down"]);
});

test("a copy on someone else's address does not watch our sites", async () => {
  vi.stubEnv("SITE_URL", "https://traces.acme.example");
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "");
  app = broken;
  await check(convexTest(schema, modules));
  expect(fetch).not.toHaveBeenCalled();
});
