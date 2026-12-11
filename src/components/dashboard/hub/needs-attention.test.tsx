import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, test, vi } from "vitest";
import { attentionHref, attentionKind } from "./attention-items";

const useQuery = vi.fn();
vi.mock("convex/react", () => ({ useQuery: (...args: unknown[]) => useQuery(...args) }));
vi.mock("convex/_generated/api", () => ({ api: { alerts: { listNeedingAttention: "alerts:listNeedingAttention" } } }));

import { NeedsAttention } from "./needs-attention";

beforeEach(() => useQuery.mockReset());

test("maps alert types to a kind and links to the exact run", () => {
  expect(attentionKind("run_failed")).toBe("failure");
  expect(attentionKind("cost_exceeded")).toBe("cost");
  expect(attentionKind("duration_exceeded")).toBe("slow");
  expect(attentionKind("whatever")).toBe("other");
  expect(attentionHref("p1", "run/1")).toBe("/dashboard/p1/runs/run%2F1");
});

test("lists items across projects, each linking to its run", () => {
  useQuery.mockReturnValue([
    { _id: "a1", projectId: "p1", projectName: "Support bot", runId: "r1", type: "run_failed", message: "Tool call failed", triggeredAt: "2026-12-11T10:00:00Z" },
    { _id: "a2", projectId: "p2", projectName: "Research", runId: "r2", type: "cost_exceeded", message: "Run cost $4.20", triggeredAt: "2026-12-11T09:00:00Z" },
  ]);
  const html = renderToStaticMarkup(<NeedsAttention projects={[{ _id: "p1", name: "Support bot" }, { _id: "p2", name: "Research" }]} />);
  expect(html).toContain('href="/dashboard/p1/runs/r1"');
  expect(html).toContain('href="/dashboard/p2/runs/r2"');
  expect(html).toContain("Cost spike");
});

test("shows an all-clear when nothing needs attention", () => {
  useQuery.mockReturnValue([]);
  expect(renderToStaticMarkup(<NeedsAttention projects={[{ _id: "p1", name: "A" }]} />)).toContain("All clear");
});
