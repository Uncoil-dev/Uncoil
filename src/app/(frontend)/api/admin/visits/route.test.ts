import { beforeEach, expect, it, vi } from "vitest";

const access = vi.fn();
const readDailyCounts = vi.fn();
vi.mock("@/lib/auth-server", () => ({ fetchAuthQuery: () => access() }));
vi.mock("@/lib/redis-cache", () => ({ readDailyCounts: (keys: string[]) => readDailyCounts(keys) }));

const { GET } = await import("./route");
const get = () => GET(new Request("https://admin.uncoil.dev/api/admin/visits", { headers: { host: "admin.uncoil.dev" } }));

beforeEach(() => { readDailyCounts.mockReset().mockImplementation(async (keys: string[]) => keys.map(() => ({ "homepage|x.com": "2" }))); });

it.each([null, { allowed: false, passed: false }, { allowed: true, passed: false }])("hides the totals and sets no cookie for %j", async (who) => {
  access.mockResolvedValue(who);
  const response = await get();
  expect(response.status).toBe(404);
  expect(response.headers.get("set-cookie")).toBeNull();
  expect(readDailyCounts).not.toHaveBeenCalled();
});

it("gives an admin 30 days and leaves this browser out of the count from now on", async () => {
  access.mockResolvedValue({ allowed: true, passed: true });
  const response = await get();
  const { days } = await response.json();
  expect(days).toHaveLength(30);
  expect(days[29]).toMatchObject({ day: new Date().toISOString().slice(0, 10), pages: { homepage: 2 }, sources: { "x.com": 2 } });
  expect(response.headers.get("set-cookie")).toMatch(/uncoil_own_visit=1;.*Domain=\.uncoil\.dev.*Secure/i);
});
