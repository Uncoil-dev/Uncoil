import { NextRequest } from "next/server";
import { beforeEach, expect, it, vi } from "vitest";

const addDailyCount = vi.fn();
const waiting: Promise<unknown>[] = [];
vi.mock("@/lib/redis-cache", () => ({ addDailyCount: (...args: unknown[]) => addDailyCount(...args) }));
vi.mock("next/server", async (load) => ({ ...(await load<typeof import("next/server")>()), after: (task: () => Promise<unknown>) => { waiting.push(task()); } }));

const { POST } = await import("./route");

const CHROME = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";
const post = (headers: Record<string, string> = {}, body = '{"page":"homepage","source":"www.reddit.com"}') =>
  POST(new NextRequest("https://eu.cloud.uncoil.dev/api/visit", { method: "POST", body, headers: { origin: "https://www.uncoil.dev", "user-agent": CHROME, "x-forwarded-for": "203.0.113.7", "content-length": String(body.length), ...headers } }));

beforeEach(() => { vi.useRealTimers(); waiting.length = 0; addDailyCount.mockReset().mockResolvedValue(undefined); });

it("stores the day, the page and the site, and nothing about the visitor", async () => {
  expect((await post()).status).toBe(204);
  expect(addDailyCount).toHaveBeenCalledOnce();
  const [key, field, overflow] = addDailyCount.mock.calls[0];
  expect(key).toMatch(/^uncoil:visits:\d{4}-\d\d-\d\d$/);
  expect([field, overflow]).toEqual(["homepage|reddit.com", "homepage|other"]);
  expect(JSON.stringify(addDailyCount.mock.calls)).not.toMatch(/203\.0|Chrome|Mozilla/);
});

it.each([
  ["another site", { origin: "https://example.com" }],
  ["a bot", { "user-agent": "Googlebot/2.1" }],
])("ignores %s", async (_, headers) => {
  expect((await post(headers)).status).toBe(204);
  expect(addDailyCount).not.toHaveBeenCalled();
});

it("answers as usual when the store is down", async () => {
  addDailyCount.mockRejectedValue(new Error("Redis is down"));
  expect((await post()).status).toBe(204);
  await expect(Promise.all(waiting)).resolves.toBeDefined();
});

it.each([["a long body", "301"], ["a body of unknown length", ""]])("refuses %s without reading it", async (_, length) => {
  const request = new NextRequest("https://eu.cloud.uncoil.dev/api/visit", { method: "POST", body: '{"page":"homepage","source":"x.com"}', headers: { origin: "https://www.uncoil.dev", "user-agent": CHROME, "content-length": length } });
  expect((await POST(request)).status).toBe(204);
  expect(request.bodyUsed).toBe(false);
  expect(addDailyCount).not.toHaveBeenCalled();
});

it("stops counting past the limit, and starts again the next minute", async () => {
  vi.useFakeTimers({ now: Date.UTC(2030, 0, 1) });
  for (let i = 0; i < 1_205; i++) expect((await post()).status).toBe(204);
  expect(addDailyCount).toHaveBeenCalledTimes(1_200);
  vi.setSystemTime(Date.UTC(2030, 0, 1, 0, 1));
  await post();
  expect(addDailyCount).toHaveBeenCalledTimes(1_201);
});
