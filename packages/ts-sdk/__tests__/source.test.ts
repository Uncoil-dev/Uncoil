import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { hostname, tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { agentSource } from "../src/source";

afterEach(() => { vi.restoreAllMocks(); });

describe("agentSource", () => {
  it("is the same anywhere inside one agent's folder and differs between two agents of one repository", () => {
    const repo = realpathSync(mkdtempSync(join(tmpdir(), "uncoil-source-")));
    for (const app of ["support", "billing"]) {
      mkdirSync(join(repo, app, "src"), { recursive: true });
      writeFileSync(join(repo, app, "package.json"), "{}");
    }
    const from = (...parts: string[]) => { vi.spyOn(process, "cwd").mockReturnValue(join(repo, ...parts)); return agentSource(); };
    expect(from("support", "src")).toBe(from("support"));
    expect(from("billing")).not.toBe(from("support"));
    // The Python SDK's test holds the same formula, so either SDK's setup check recognises the other's runs.
    expect(from("support")).toBe(createHash("sha256").update(`${hostname()}\n${join(repo, "support")}`).digest("hex").slice(0, 16).replace(/\d/g, (digit) => "ghijklmnop"[Number(digit)]));
    expect(from("support")).toMatch(/^[a-p]{16}$/);
  });
});
