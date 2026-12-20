import { describe, expect, it } from "vitest";
import { BRAND_JSON_LD, BRAND_PROFILES, ORG_ID, ORG_PROFILES } from "./about";

describe("ORG_PROFILES", () => {
  it("lists the public profile URLs in a stable order", () => {
    expect(ORG_PROFILES).toEqual([
      "https://github.com/Uncoil-dev/Uncoil",
      "https://www.npmjs.com/package/@uncoil.dev/sdk",
      "https://pypi.org/project/uncoil-sdk/",
    ]);
  });

  it("contains only unique, valid https URLs", () => {
    expect(new Set(ORG_PROFILES).size).toBe(ORG_PROFILES.length);
    for (const url of ORG_PROFILES) {
      expect(new URL(url).protocol).toBe("https:");
    }
  });
});

describe("brand structured data", () => {
  it("names the site and the company Uncoil, linked to each other", () => {
    const [org, site] = BRAND_JSON_LD;
    expect(org).toMatchObject({ "@type": "Organization", "@id": ORG_ID, name: "Uncoil", url: "https://www.uncoil.dev/" });
    expect(site).toMatchObject({ "@type": "WebSite", name: "Uncoil", url: "https://www.uncoil.dev/", publisher: { "@id": ORG_ID } });
    expect(site.alternateName).toContain("uncoil.dev");
  });

  it("states what Uncoil is and who runs it, so the name is not confused with other companies", () => {
    const [org] = BRAND_JSON_LD;
    expect(org.description).toContain("AI agent tracing for developers");
    expect(org.founder).toMatchObject({ "@type": "Person", name: "Kristoffer Bon" });
  });

  it("points sameAs at every public profile, the package pages included", () => {
    const [org] = BRAND_JSON_LD;
    expect(org.sameAs).toEqual(BRAND_PROFILES);
    for (const url of ORG_PROFILES) expect(BRAND_PROFILES).toContain(url);
    expect(BRAND_PROFILES).toContain("https://github.com/Uncoil-dev");
    expect(BRAND_PROFILES).toContain("https://www.linkedin.com/company/uncoil-dev");
    expect(BRAND_PROFILES).toContain("https://x.com/uncoil_dev");
    expect(BRAND_PROFILES).toContain("https://alternativeto.net/software/uncoil/about/");
    expect(new Set(BRAND_PROFILES).size).toBe(BRAND_PROFILES.length);
  });
});
