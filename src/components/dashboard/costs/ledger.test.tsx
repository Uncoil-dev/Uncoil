import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { CostGroup } from "@/lib/tinybird";
import { Ledger } from "./costs-explorer";

const row = (key: string, costUsd: number, extra: Partial<CostGroup> = {}): CostGroup => ({ key, calls: 2, traces: 1, costUsd, inputTokens: 0, outputTokens: 0, avgLatencyMs: 5, ...extra });
const text = (rows: CostGroup[], insideKnown = true) => renderToStaticMarkup(createElement(Ledger, { rows, total: 4, incomplete: false, label: "Tool", one: "tool", insideKnown, onPick: () => {} })).replace(/<[^>]+>/g, "|").replace(/\|+/g, "|");

describe("Ledger", () => {
  it("shows what the steps inside a tool cost and leaves the rest of spend on own costs", () => {
    const shown = text([row("check", 0, { insideUsd: 2 }), row("search", 1, { insideUsd: 0.5 }), row("odd", 0, { insideUnknownSteps: 1 })]);
    expect(shown).toContain("|50%|");
    expect(shown).toContain("|$2.00 inside|");
    expect(shown).not.toContain("$0.00");
    expect(shown).toContain("|$1.00 + $0.5000 inside|");
    expect(shown).toContain("|No price yet|");
    // $4.00 in total, $1.00 of it on a listed row itself.
    expect(shown).toMatch(/Rest of spend .*\|\$3\.00\|/);
    expect(shown).toContain("The total already has that money");
  });

  it("has no note about inside costs when no tool holds other steps", () => {
    const shown = text([row("search", 4)]);
    expect(shown).toContain("|$4.00|");
    expect(shown).not.toContain("nside");
  });

  it("says so when the inside costs could not be read", () => {
    expect(text([row("check", 0)], false)).toContain("could not be worked out for this range");
  });
});
