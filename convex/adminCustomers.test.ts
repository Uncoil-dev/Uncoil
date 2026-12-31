import { describe, expect, it } from "vitest";
import { ALERT_SCAN_CAP, loadCustomerData } from "./adminCustomers";

type Row = Record<string, unknown> & { _id: string };

// Minimal in-memory db that counts how many rows the code actually reads.
function fakeCtx(tables: Record<string, Row[]>) {
  const reads = { alerts: 0 };
  const query = (name: string) => {
    let rows = [...(tables[name] ?? [])];
    const builder = {
      withIndex(_index: string, build?: (q: { eq: (f: string, v: unknown) => unknown }) => unknown) {
        const conds: [string, unknown][] = [];
        const q = { eq: (f: string, v: unknown) => (conds.push([f, v]), q) };
        build?.(q);
        rows = rows.filter((r) => conds.every(([f, v]) => r[f] === v));
        return builder;
      },
      filter(fn: (q: unknown) => unknown) {
        void fn;
        rows = rows.filter((r) => r.isInternalTest !== true);
        return builder;
      },
      order(dir: "asc" | "desc") {
        if (dir === "desc") rows.reverse();
        return builder;
      },
      async take(n: number) {
        return rows.slice(0, n);
      },
      async *[Symbol.asyncIterator]() {
        for (const row of rows) {
          if (name === "alerts") reads.alerts++;
          yield row;
        }
      },
    };
    return builder;
  };
  return { ctx: { db: { query } } as never, reads };
}

describe("loadCustomerData alert scans", () => {
  it("stops reading when flagged-project alerts fill the table and reports partial results", async () => {
    const internal: Row = { _id: "p_internal", isInternalTest: true, ownerId: "o1" };
    const customer: Row = { _id: "p_customer", ownerId: "o2" };
    const total = ALERT_SCAN_CAP * 3;
    const alerts: Row[] = Array.from({ length: total }, (_, i) => ({
      _id: `a${i}`, projectId: "p_internal", state: "active", triggeredAt: String(i),
    }));
    // Oldest alert belongs to a customer, so a full scan would find it.
    alerts.unshift({ _id: "a_customer", projectId: "p_customer", state: "active", triggeredAt: "0" });
    const { ctx, reads } = fakeCtx({ projects: [customer, internal], alerts });

    const data = await loadCustomerData(ctx);

    expect(reads.alerts).toBeLessThanOrEqual(ALERT_SCAN_CAP * 3);
    expect(reads.alerts).toBeLessThan(total);
    expect(data.alertsTruncated).toBe(true);
  });

  it("is not truncated when every alert is read", async () => {
    const customer: Row = { _id: "p_customer", ownerId: "o2" };
    const alerts: Row[] = [{ _id: "a1", projectId: "p_customer", state: "active", triggeredAt: "1" }];
    const { ctx } = fakeCtx({ projects: [customer], alerts });

    const data = await loadCustomerData(ctx);

    expect(data.alertsTruncated).toBe(false);
    expect(data.openAlertCount).toBe(1);
  });
});

it("does not take an uploaded log as data a customer's agent sent", async () => {
  const run = (projectId: string, runId: string): Row => ({ _id: runId, projectId, runId, startedAt: "2026-12-20T10:00:00.000Z" });
  const { ctx } = fakeCtx({ projects: [{ _id: "p1", ownerId: "o1" }, { _id: "p2", ownerId: "o2" }], agentRuns: [run("p1", "kept_1"), run("p2", "run_1")] });
  expect([...(await loadCustomerData(ctx)).latestRunAt.keys()]).toEqual(["p2"]);
});
