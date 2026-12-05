import { describe, expect, it } from "vitest";

import { plans } from "./pricing-plans";
import { sections } from "./how-we-work";

const titled = (title: string) => sections.find((s) => s.title === title)?.items ?? [];

describe("how we work statements", () => {
  it("states every plan price from the pricing source", () => {
    const [prices] = titled("Pricing");
    for (const p of plans) expect(prices.text).toContain(`${p.name} is $${p.monthly}`);
  });

  it("gives each statement a proof link that is a site path or https URL", () => {
    for (const s of sections.flatMap((x) => x.items)) {
      expect(s.proof.href).toMatch(/^(\/|https:\/\/)/);
      expect(s.proof.label.length).toBeGreaterThan(0);
    }
  });

  it("keeps the positional groups the page body destructures", () => {
    expect(titled("Pricing")).toHaveLength(3);
    expect(titled("Export and deletion")).toHaveLength(3);
    expect(titled("Support")).toHaveLength(4);
  });
});
