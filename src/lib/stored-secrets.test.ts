import { expect, it, vi } from "vitest";

const project = vi.hoisted(() => ({ redactionEnabled: true }));
vi.mock("@/lib/convex-server", () => ({ getAuthedConvexClient: async () => ({ query: async () => project }) }));
const { hideListSecrets } = await import("./stored-secrets");

it("hides a secret that ended up in the reason a run failed, unless the project turned hiding off", async () => {
  const rows = [{ runId: "r1", evidence: `call_api failed with Bearer ${"sk-proj-"}${"a1B2".repeat(10)}` }, { runId: "r2", evidence: "refund_order returned an error (HTTPError)" }];
  const hidden = await hideListSecrets("p1", rows);
  expect(hidden[0]!.evidence).not.toContain("a1B2a1B2");
  expect(hidden[1]).toEqual(rows[1]);
  project.redactionEnabled = false;
  expect(await hideListSecrets("p2", rows)).toEqual(rows);
});
