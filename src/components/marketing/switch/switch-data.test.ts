import { describe, expect, it } from "vitest";
import {
  CODE_TABS,
  MIGRATION_GUIDE_HREF,
  MOVES,
  TOOLS,
  WEEK,
  changedLines,
} from "./switch-data";

describe("switch page data", () => {
  it("keeps every move inside the watched week and ends on turning the old tool off", () => {
    for (const m of MOVES) expect(m.day).toBeGreaterThanOrEqual(0);
    expect(MOVES.at(-1)?.day).toBe(WEEK);
  });

  it("points the exporter example at the full OTLP address without /v1/traces", () => {
    const otel = CODE_TABS.find((c) => c.id === "otel")!;
    expect(otel.after).toContain("/api/otel");
    expect(otel.after).not.toContain("/v1/traces");
  });

  it("links the migration guide by the docs page slug", () => {
    expect(MIGRATION_GUIDE_HREF).toBe("/docs/migrate-from-proxy-logging");
  });

  it("counts only the lines you type, not comments or blank lines", () => {
    expect(CODE_TABS.map(changedLines)).toEqual([2, 2, 2]);
  });

  it("gives every tool a guide that exists, and keeps the old page anchors", async () => {
    const { existsSync } = await import("node:fs");
    for (const t of TOOLS) {
      if (t.guide.startsWith("/docs/"))
        expect(
          existsSync(`content/docs/${t.guide.slice(6)}.mdoc`),
          t.guide,
        ).toBe(true);
    }
    expect(TOOLS.map((t) => t.slug)).toEqual(
      expect.arrayContaining(["langfuse", "langsmith", "helicone"]),
    );
  });
});
