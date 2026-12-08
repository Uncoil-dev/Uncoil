import { describe, expect, it } from "vitest";
import { CODE_TABS, MIGRATION_GUIDE_HREF, MOVES, WEEK } from "./switch-data";
import { moveGuides } from "./switch-guides";

describe("switch page data", () => {
  it("keeps every move inside the watched week and ends on turning the old tool off", () => {
    for (const m of MOVES) expect(m.day).toBeGreaterThanOrEqual(0);
    expect(MOVES.at(-1)?.day).toBe(WEEK);
  });

  it("has a guide with steps for each tool people move from", () => {
    const guides = moveGuides();
    expect(guides.map((g) => g.slug)).toEqual(["langfuse", "langsmith", "helicone"]);
    for (const g of guides) expect(g.steps.length).toBeGreaterThan(0);
  });

  it("points the exporter example at the full OTLP address without /v1/traces", () => {
    const otel = CODE_TABS.find((c) => c.id === "otel")!;
    expect(otel.after).toContain("/api/otel");
    expect(otel.after).not.toContain("/v1/traces");
  });

  it("links the migration guide by the docs page slug", () => {
    expect(MIGRATION_GUIDE_HREF).toBe("/docs/migrate-from-proxy-logging");
  });
});
