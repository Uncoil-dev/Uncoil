import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => Object.assign(process.env, { CLICKHOUSE_URL: "http://clickhouse.test", CLICKHOUSE_USER: "u", CLICKHOUSE_PASSWORD: "p" }));
import { listSteps } from "./run-steps";
import { getStepsForRun } from "./tinybird";

const queries: string[] = [];
const row = (spanId: string, extra: Record<string, unknown> = {}) => ({ spanId, parentSpanId: "", spanType: "tool", toolName: "search", modelId: "", errorType: "", errorMessage: "", latencyMs: 1, costUsd: 0, createdAt: "2026-01-01 00:00:00", metadata: "", ...extra });

function answer(...results: unknown[][]) {
  vi.stubGlobal("fetch", vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    queries.push(`${decodeURIComponent(String(url))} ${String(init?.body ?? "")}`);
    return Response.json({ data: results[queries.length - 1] ?? [] });
  }));
}

beforeEach(() => { queries.length = 0; });
afterEach(() => { vi.unstubAllGlobals(); });

describe("getStepsForRun", () => {
  it("reads a healthy run in start order with one query and no recorded text", async () => {
    answer([row("b", { metadata: '{"uncoil.start_ms":20}' }), row("a", { metadata: '{"uncoil.start_ms":10}' })]);
    const steps = await getStepsForRun("run_1", "p");
    expect(steps.map((step) => [step.spanId, step.createdAt, step.input])).toEqual([["a", "2026-01-01 00:00:00.010", ""], ["b", "2026-01-01 00:00:00.020", ""]]);
    expect(queries).toHaveLength(1);
    expect(queries[0]).not.toMatch(/SELECT \*|\binput\b|\boutput\b|stackTrace|attachments/);
  });

  it("never calls a timed out call recovered when only its flag says so", async () => {
    const aborted = { errorType: "Aborted", errorMessage: "stopped", timedOut: true };
    const listed = async () => listSteps(await getStepsForRun("run_1", "p"), { text: String, error: String });
    const later = row("b", { createdAt: "2026-01-01 00:00:01" });
    const inputs = [{ sharedInput: '{"q":1}', spanIds: ["a", "b"] }];
    answer([row("a", aborted), later], inputs);
    expect(await listed()).toMatch(/\| FAILED \|.*Aborted: stopped/);
    expect(queries[0]).toContain("timedOut");
    queries.length = 0;
    answer([row("a", { streamSequence: 0 }), row("a", { ...aborted, streamSequence: 1 }), later], inputs);
    expect(await listed()).not.toContain("worked later");
    queries.length = 0;
    answer([row("a", { ...aborted, timedOut: false }), later], inputs);
    expect(await listed()).toContain("FAILED, the same call worked later");
  });

  it("adds the input of failed tool calls that were made again", async () => {
    answer([row("a", { errorType: "RateLimit" }), row("b"), row("c")], [{ sharedInput: '{"q":1}', spanIds: ["a", "b"] }]);
    expect((await getStepsForRun("run'1", "p")).map((step) => step.input)).toEqual(['{"q":1}', '{"q":1}', ""]);
    expect(queries[1]).toContain("projectId = 'p'");
    expect(queries[1]).not.toContain("run'1'");
  });
});
