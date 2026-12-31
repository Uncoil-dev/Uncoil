import { convexTest } from "convex-test";
import { afterEach, expect, test, vi } from "vitest";
import { internal } from "./_generated/api";
import schema from "./schema";
const modules = import.meta.glob("./**/*.ts");

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

test("one email per level and month, and a failed email is tried again", async () => {
  vi.stubEnv("RESEND_API_KEY", "test-key");
  vi.stubEnv("BREVO_API_KEY", "");
  vi.stubEnv("UNCOIL_ABUSE_ALERT_EMAIL", "ops@example.com");
  vi.spyOn(console, "error").mockImplementation(() => {});
  let up = false;
  const subjects: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
    if (!up) return new Response("{}", { status: 500 });
    subjects.push(JSON.parse(String(init.body)).subject);
    return new Response("{}", { status: 200 });
  }));
  const t = convexTest(schema, modules);
  const check = (usedGb: number, month = "2027-01") => t.action(internal.databaseNotices.warn, { usedGb, includedGb: 1, month });

  expect(await check(0.49)).toBe("below");
  await expect(check(0.52)).rejects.toThrow("not sent");
  up = true;
  expect(await check(0.52)).toBe("sent");
  expect(await check(0.6)).toBe("already sent");
  expect(await check(0.93)).toBe("sent");
  expect(await check(0.94)).toBe("already sent");
  expect(await check(0.55, "2027-02")).toBe("sent");
  expect(subjects.map((subject) => subject.match(/\d+%/)?.[0])).toEqual(["52%", "93%", "55%"]);
});
