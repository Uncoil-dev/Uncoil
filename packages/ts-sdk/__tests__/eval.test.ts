import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { Eval, exactMatch, includes } from "../src/eval";

const dir = () => mkdtempSync(join(tmpdir(), "uncoil-eval-"));
const data = [
  { name: "capital", input: "capital of France", expected: "Paris" },
  { name: "sum", input: "2+2", expected: "4" },
];
const answers: Record<string, string> = { "capital of France": "Paris", "2+2": "5" };

afterEach(() => { process.exitCode = undefined; });

describe("Eval", () => {
  it("scores every case and fails the process when the pass rate is under the minimum", async () => {
    const report = await Eval("qa", { data, task: (q: string) => answers[q], scores: [exactMatch], minPassRate: 1, trace: false, quiet: true });
    expect(report.cases.map((c) => [c.name, c.passed, c.scores.exactMatch])).toEqual([["capital", true, 1], ["sum", false, 0]]);
    expect(report.passRate).toBe(0.5);
    expect(report.pass).toBe(false);
    expect(process.exitCode).toBe(1);
  });

  it("records a thrown task as a failed case with its error instead of stopping the run", async () => {
    const report = await Eval("qa", { data, task: (q: string) => { if (q === "2+2") throw new Error("model timeout"); return "Paris"; }, scores: [exactMatch], minPassRate: 0, trace: false, quiet: true });
    expect(report.cases[1]).toMatchObject({ passed: false, error: "model timeout" });
    expect(report.pass).toBe(true);
  });

  it("fails on a case that passed in the baseline file and writes a results file the PR comment action reads", async () => {
    const folder = dir();
    const baseline = join(folder, "main.json");
    writeFileSync(baseline, JSON.stringify({ cases: [{ name: "capital", passed: true }, { name: "sum", passed: true }] }));
    const out = join(folder, "pr.json");
    const report = await Eval("qa", { data, task: (q: string) => answers[q], scores: [includes], minPassRate: 0, baseline, out, trace: false, quiet: true });
    expect(report.regressions).toEqual(["sum"]);
    expect(report.pass).toBe(false);
    const written = JSON.parse(readFileSync(out, "utf8"));
    expect(written.cases.map((c: { name: string; passed: boolean }) => [c.name, c.passed])).toEqual([["capital", true], ["sum", false]]);
  });

  it("refuses to run with no scorers or with two cases of the same name", async () => {
    await expect(Eval("qa", { data, task: String, scores: [], trace: false, quiet: true })).rejects.toThrow("at least one scorer");
    await expect(Eval("qa", { data: [data[0], data[0]], task: String, scores: [exactMatch], trace: false, quiet: true })).rejects.toThrow('"capital" is used twice');
  });

  it("passes numeric scores at or above the case threshold", async () => {
    const report = await Eval("qa", { data: [{ input: "a" }, { input: "b" }], task: (q: string) => q, scores: [({ output }) => (output === "a" ? 0.8 : 0.6)], threshold: 0.7, minPassRate: 0, trace: false, quiet: true });
    expect(report.cases.map((c) => [c.name, c.passed])).toEqual([["case 1", true], ["case 2", false]]);
  });
});
