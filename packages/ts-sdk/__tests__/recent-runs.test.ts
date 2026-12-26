import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** Loads the SDK as a fresh process started in `cwd` would. */
async function loadFrom(cwd: string) {
  vi.resetModules();
  vi.spyOn(process, "cwd").mockReturnValue(cwd);
  return { ...(await import("../src/recent-runs")), ...(await import("../src/index")) };
}

describe("recent runs", () => {
  let home = "", repo = "";
  beforeEach(() => {
    home = realpathSync(mkdtempSync(join(tmpdir(), "uncoil-home-")));
    repo = join(home, "repo");
    for (const app of ["support", "billing"]) {
      mkdirSync(join(repo, app, "src"), { recursive: true });
      writeFileSync(join(repo, app, "package.json"), "{}");
    }
    vi.stubEnv("HOME", home);
    vi.stubEnv("USERPROFILE", home);
  });
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

  it("keeps each agent's runs apart and finds them from anywhere in its folder, newest first", async () => {
    const support = await loadFrom(join(repo, "support"));
    vi.spyOn(process, "cwd").mockReturnValue(join(repo, "billing")); // changes directory before its first step
    for (const run of ["run_1", "run_2", "run_1"]) support.rememberRun(run);
    expect((await loadFrom(join(repo, "support", "src"))).recentRuns()).toEqual({ runs: ["run_2", "run_1"], silent: false });
    expect((await loadFrom(join(repo, "billing"))).recentRuns()).toEqual({ runs: [], silent: false });
    // The Python SDK's test holds the same file name, so either SDK's setup check finds the other's runs.
    const name = createHash("sha256").update(join(repo, "support")).digest("hex").slice(0, 16);
    expect(readFileSync(join(home, ".uncoil", "runs", `${name}.txt`), "utf8")).toBe("run_1\nrun_2\n");
  });

  it("leaves out the runs from before the SDK last started", async () => {
    vi.stubEnv("UNCOIL_SPOOL", "");
    const old = await loadFrom(join(repo, "support"));
    old.noteStart();
    old.rememberRun("old_run");
    const { init, uninit, recentRuns, rememberRun } = await loadFrom(join(repo, "support"));
    init();
    uninit();
    expect(recentRuns()).toEqual({ runs: [], silent: true });
    rememberRun("new_run");
    expect(recentRuns()).toEqual({ runs: ["new_run"], silent: false });
  });

  it("stays small", async () => {
    const { rememberRun, recentRuns } = await loadFrom(join(repo, "support"));
    for (let i = 0; i < 3000; i++) rememberRun(`run_${i}_${"x".repeat(60)}`);
    expect(recentRuns().runs).toHaveLength(50);
    expect(recentRuns().runs[0]).toMatch(/^run_2999_/);
    const [file] = (await import("node:fs")).readdirSync(join(home, ".uncoil", "runs"));
    expect((await import("node:fs")).statSync(join(home, ".uncoil", "runs", file)).size).toBeLessThan(120_000);
  });

  it("notes the run of a sent step unless notes on disk are off, and sends nothing about the folder", async () => {
    const bodies: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => { bodies.push(String(init.body)); return new Response("{}", { status: 202 }); }));
    const { UncoilClient, recentRuns } = await loadFrom(join(repo, "support"));
    for (const [runId, spool, env] of [["off", false, ""], ["env_off", undefined, "off"], ["on", undefined, ""]] as const) {
      vi.stubEnv("UNCOIL_SPOOL", env);
      const client = new UncoilClient({ apiKey: "uncoil_sk_live_eu_test", spool });
      await client.ingest({ runId, spanType: "tool", input: "x" });
      await client.flush();
    }
    expect(recentRuns().runs).toEqual(["on"]);
    expect(existsSync(join(home, ".uncoil", "spool"))).toBe(false); // the ids alone, no steps
    expect(bodies).toHaveLength(3);
    expect(bodies.map((body) => JSON.parse(body).metadata)).toEqual([{}, {}, {}]);
  });
});
