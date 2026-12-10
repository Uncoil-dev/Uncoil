import { describe, expect, it } from "vitest";
import { judgeCodeRun } from "./try-on-runs";

const run = (output: string) => ({ runId: "r", input: "", output, passed: null, reason: "" });

describe("judgeCodeRun", () => {
  it("passes and fails a real run output with the rule", () => {
    expect(judgeCodeRun("json_valid", run('{"a":1}')).passed).toBe(true);
    expect(judgeCodeRun("json_valid", run("nope")).passed).toBe(false);
  });
  it("reports a rule that cannot run instead of failing the run", () => {
    expect(judgeCodeRun("regex:/(/", run("x"))).toMatchObject({ passed: null, reason: "That regular expression is not valid." });
  });
});
