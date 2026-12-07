import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { integrations } from "@/lib/integrations-list";
import { integrationFaqs } from "@/components/marketing/integrations/integrations-body";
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
});
