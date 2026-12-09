import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { integrations } from "@/lib/integrations-list";
import { integrationFaqs } from "@/components/marketing/integrations/faqs";
import { matches } from "@/components/marketing/integrations/stack";
import { TILES } from "@/components/marketing/integrations/tiles";
import { integrationPages } from "@/lib/seo-pages";
import { describe, expect, it } from "vitest";

const source = readFileSync(join(__dirname, "page.tsx"), "utf8");

function sdkMentions(term: string) {
  try {
    return execFileSync("grep", ["-rli", term, "packages/ts-sdk/src", "packages/python-sdk/src"], { encoding: "utf8" }).trim();
  } catch {
    return "";
  }
}

describe("integrations page claims", () => {
  it("only claims extended-thinking spans if an SDK records them", () => {
    if (/extended[- ]thinking/i.test(source)) expect(sdkMentions("thinking")).not.toBe("");
  });

  it("lists each adapter once and keeps the five-question FAQ", () => {
    const names = integrations.map((i) => i.name);
    expect(new Set(names).size).toBe(names.length);
    expect(integrationFaqs).toHaveLength(5);
  });

  it("puts every setup guide in the stack finder, linked to its page", () => {
    const hrefs = new Set(TILES.map((t) => t.href));
    expect(integrationPages.filter((p) => !hrefs.has(`/integrations/${p.slug}`)).map((p) => p.slug)).toEqual([]);
  });

  it("finds a tool however its name is typed", () => {
    const find = (q: string) => TILES.filter((t) => matches(t, q, "all")).map((t) => t.name);
    expect(find("nextjs")).toContain("Next.js");
    expect(find("open telemetry")).toContain("OpenTelemetry");
    expect(TILES.filter((t) => matches(t, "", "alerts")).every((t) => t.group === "alerts")).toBe(true);
  });
});
