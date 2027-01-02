// Eval runner: runs a task over test cases, scores each output, and fails CI on a low pass rate or on regressions against a baseline.
import { builtin } from "./builtin";
import { span } from "./index";

const { existsSync, readFileSync, writeFileSync } = builtin("node:fs", () => require("node:fs") as typeof import("node:fs"));

export interface EvalCase<I = unknown, E = unknown> { name?: string; input: I; expected?: E; metadata?: Record<string, unknown> }
export interface ScorerArgs<I, O, E> { input: I; output: O; expected?: E }
/** Returns a score from 0 to 1; `true`/`false` count as 1/0. */
export type Scorer<I = unknown, O = unknown, E = unknown> = ((args: ScorerArgs<I, O, E>) => number | boolean | Promise<number | boolean>) & { scorerName?: string };

export interface EvalOptions<I, O, E> {
  data: EvalCase<I, E>[] | (() => EvalCase<I, E>[] | Promise<EvalCase<I, E>[]>);
  task: (input: I, testCase: EvalCase<I, E>) => O | Promise<O>;
  scores: Scorer<I, O, E>[];
  /** A case passes when every score is at least this. Defaults to 1. */
  threshold?: number;
  /** Lowest share of passing cases (0 to 1) before the eval fails. Defaults to 1. */
  minPassRate?: number;
  /** Results file from an earlier run (e.g. main). A case that passed there and fails now fails the eval. */
  baseline?: string;
  /** Write results here as `{ cases: [{ name, passed, scores }] }`. */
  out?: string;
  /** Record each case as a run in Uncoil. Defaults to true. */
  trace?: boolean;
  /** Skip the printed summary. */
  quiet?: boolean;
}

export interface EvalCaseResult { name: string; passed: boolean; scores: Record<string, number>; output?: unknown; error?: string; durationMs: number }
export interface EvalReport { name: string; cases: EvalCaseResult[]; passRate: number; regressions: string[]; pass: boolean }

const scorerName = (scorer: { scorerName?: string; name: string }, index: number) => scorer.scorerName || scorer.name || `score${index + 1}`;
const toScore = (value: number | boolean) => (typeof value === "boolean" ? Number(value) : Math.max(0, Math.min(1, Number(value) || 0)));

/** 1 when the output equals the expected value (strings compared trimmed). */
export const exactMatch: Scorer = ({ output, expected }) =>
  typeof output === "string" && typeof expected === "string" ? output.trim() === expected.trim() : JSON.stringify(output) === JSON.stringify(expected);
/** 1 when the output text contains the expected text, ignoring case; 0 when the case has no expected value. */
export const includes: Scorer = ({ output, expected }) => expected != null && String(output ?? "").toLowerCase().includes(String(expected).toLowerCase());

function baselinePasses(path: string): Set<string> {
  if (!existsSync(path)) {
    console.warn(`Uncoil Warning: baseline file ${path} was not found, so no regressions are checked.`);
    return new Set();
  }
  const body = JSON.parse(readFileSync(path, "utf8")) as { cases?: { name: string; passed: boolean }[] };
  return new Set((body.cases ?? []).filter((c) => c.passed).map((c) => c.name));
}

/** Runs the eval and returns its report. Sets `process.exitCode = 1` when it fails so a CI step fails too. */
export async function Eval<I, O, E = unknown>(name: string, options: EvalOptions<I, O, E>): Promise<EvalReport> {
  if (options.scores.length === 0) throw new Error("Eval needs at least one scorer in `scores`.");
  const data = typeof options.data === "function" ? await options.data() : options.data;
  const names = data.map((testCase, index) => testCase.name ?? `case ${index + 1}`);
  const duplicate = names.find((caseName, index) => names.indexOf(caseName) !== index);
  if (duplicate) throw new Error(`Eval case names must be unique; "${duplicate}" is used twice.`);
  const before = options.baseline ? baselinePasses(options.baseline) : new Set<string>();
  const threshold = options.threshold ?? 1;
  const cases: EvalCaseResult[] = [];
  for (const [index, testCase] of data.entries()) {
    const caseName = names[index];
    const started = Date.now();
    const result: EvalCaseResult = { name: caseName, passed: false, scores: {}, durationMs: 0 };
    try {
      const run = () => options.task(testCase.input, testCase);
      const output = options.trace === false ? await run() : await span(`eval: ${name}`, run, { root: true, type: "agent", input: testCase.input, metadata: { eval: name, evalCase: caseName } });
      result.output = output;
      for (const [i, scorer] of options.scores.entries()) {
        result.scores[scorerName(scorer, i)] = toScore(await scorer({ input: testCase.input, output, expected: testCase.expected }));
      }
      result.passed = Object.values(result.scores).every((score) => score >= threshold);
    } catch (error) {
      result.error = error instanceof Error ? error.message : String(error);
    }
    result.durationMs = Date.now() - started;
    cases.push(result);
  }

  const passRate = cases.length ? cases.filter((c) => c.passed).length / cases.length : 0;
  const regressions = cases.filter((c) => !c.passed && before.has(c.name)).map((c) => c.name);
  const pass = cases.length > 0 && passRate >= (options.minPassRate ?? 1) && regressions.length === 0;
  const report: EvalReport = { name, cases, passRate, regressions, pass };

  if (options.out) writeFileSync(options.out, JSON.stringify(report, null, 2));
  if (!options.quiet) console.log(formatEval(report));
  if (!pass) process.exitCode = 1;
  return report;
}

/** A PASS or FAIL line with the pass rate, then one line per failing case. */
export function formatEval(report: EvalReport): string {
  const passed = report.cases.filter((c) => c.passed).length;
  const lines = [`${report.pass ? "PASS" : "FAIL"}  ${report.name}: ${passed} of ${report.cases.length} cases passed (${(report.passRate * 100).toFixed(1)}%)`];
  for (const c of report.cases.filter((c) => !c.passed)) {
    const detail = c.error ? `error: ${c.error}` : Object.entries(c.scores).map(([k, v]) => `${k} ${v}`).join(", ");
    lines.push(`  - ${c.name}${report.regressions.includes(c.name) ? " (passed before)" : ""}: ${detail}`);
  }
  return lines.join("\n");
}
