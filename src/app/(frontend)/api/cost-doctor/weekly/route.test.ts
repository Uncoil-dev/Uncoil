import { beforeEach, describe, expect, it, vi } from "vitest";

const costDoctor = vi.fn();
vi.mock("@/lib/cost-doctor-data", () => ({ costDoctor: (...args: unknown[]) => costDoctor(...args) }));

import { POST } from "./route";

const call = (body: unknown, token?: string) =>
  POST(new Request("http://test/api/cost-doctor/weekly", { method: "POST", headers: token ? { authorization: `Bearer ${token}` } : {}, body: JSON.stringify(body) }) as never);

describe("weekly cost doctor route", () => {
  beforeEach(() => {
    process.env.UNCOIL_RETENTION_SECRET = "s3cret";
    costDoctor.mockReset();
  });

  it("refuses calls without the job secret and never reads data", async () => {
    expect((await call({ projectId: "p1" })).status).toBe(401);
    expect((await call({ projectId: "p1" }, "wrong")).status).toBe(401);
    expect(costDoctor).not.toHaveBeenCalled();
  });

  it("returns the top three fixes as lines with the total", async () => {
    const fix = (n: number) => ({ id: `d${n}`, rule: "duplicates", model: "gpt-4o", title: `Fix ${n}`, detail: "", savedUsd: 10 - n, calls: 1 });
    costDoctor.mockResolvedValue({ fixes: [fix(1), fix(2), fix(3), fix(4)] });
    const response = await call({ projectId: "p1" }, "s3cret");
    expect(await response.json()).toEqual({ totalUsd: 30, lines: ["Fix 1: $9.00 a week", "Fix 2: $8.00 a week", "Fix 3: $7.00 a week"] });
  });

  it("rejects a missing project id", async () => {
    expect((await call({}, "s3cret")).status).toBe(400);
  });
});
