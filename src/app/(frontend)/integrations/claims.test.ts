import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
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
});
