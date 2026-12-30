import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { HOSTED_AI } from "./hosted-ai";
import { plans } from "./pricing-plans";
import { notDoing, sections } from "./how-we-work";
import { UNCOIL_REGIONS, getAvailableRegions } from "./regions";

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

  it("describes the regions that are offered, matching the region config", () => {
    const text = titled("Where data is stored").map((s) => s.text).join(" ");
    for (const region of Object.values(UNCOIL_REGIONS)) {
      const offered = getAvailableRegions().some((r) => r.id === region.id);
      const claimsOffered = new RegExp(`runs in the ${region.shortName} region`).test(text);
      expect(claimsOffered).toBe(offered);
      if (!offered) expect(text).toContain(`A ${region.shortName} region is not offered yet`);
    }
  });

  it("lists AI checks as a service outside the EU only while Uncoil's own AI runs there", () => {
    const text = [...titled("Where data is stored"), ...notDoing].map((s) => s.text).join(" ");
    expect(/AI checks use services outside the EU|what an AI check or AI answer needs/.test(text)).toBe(!HOSTED_AI.eu);
  });

  it("does not advertise the US cloud in the site guide while it is closed", () => {
    const guide = readFileSync("public/llms.txt", "utf8");
    if (!UNCOIL_REGIONS.us.available) expect(guide).not.toMatch(/EU or US cloud/);
  });

  it("names every limit in a few words, each one different", () => {
    const titles = notDoing.map((l) => l.title);
    for (const t of titles) expect(t.split(" ").length).toBeLessThanOrEqual(6);
    expect(new Set(titles).size).toBe(titles.length);
  });
});
