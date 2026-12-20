import { describe, expect, it } from "vitest";
import { classifyRefusal, classifyRepeatedCalls } from "./evidence-classifier";
import { fixPromptForRun, type FixPromptSpan } from "./fix-prompt";
import { UNTRUSTED_TRACE_NOTICE } from "./prompt-sanitize";
import { investigateRun, type InvestigationSpan } from "./run-investigation";

const at = (n: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, n)).toISOString();
const tool = (id: string, n: number, extra: Partial<InvestigationSpan> = {}): InvestigationSpan => ({
  spanId: id, spanType: "tool", createdAt: at(n), toolName: "search", input: '{"q":"refund"}', output: '{"hits":0}', ...extra,
});
const llm = (id: string, n: number, extra: Partial<InvestigationSpan> = {}): InvestigationSpan => ({
  spanId: id, spanType: "llm", createdAt: at(n), modelId: "m", input: "hi", output: "Here is the answer.", ...extra,
});
// Only a stored failed status makes the execution failed, so the shared fixture stores one.
const failedRun = { runId: "run_1", traceName: "support", errorCount: 1, status: "failed" };
const noChecks = { failed: [], passed: [] };
const text = (result: ReturnType<typeof investigateRun>) => JSON.stringify(result);

describe("investigateRun", () => {
  it("returns nothing for a run that did not fail, even when its output looks odd", () => {
    expect(investigateRun({ summary: { runId: "r", errorCount: 0 }, spans: [tool("a", 1), tool("b", 2), tool("c", 3)], checks: noChecks })).toBeNull();
    expect(investigateRun({ summary: { runId: "r", errorCount: 2, recovered: true }, spans: [llm("a", 1)], checks: noChecks })).toBeNull();
  });

  it("follows the stored run status: failed counts, completed or still running does not", () => {
    const failed = investigateRun({ summary: { runId: "r", errorCount: 0, status: "failed" }, spans: [llm("a", 1)], checks: noChecks })!;
    expect(failed.confirmed).toContain('The stored run status is "failed".');
    expect(investigateRun({ summary: { runId: "r", errorCount: 1, status: "completed" }, spans: [llm("a", 1)], checks: noChecks })).toBeNull();
    expect(investigateRun({ summary: { runId: "r", errorCount: 1, status: "running" }, spans: [llm("a", 1)], checks: noChecks })).toBeNull();
  });

  it("returns nothing when a step recorded an error, so the step fix box covers it", () => {
    expect(investigateRun({ summary: failedRun, spans: [tool("a", 1, { errorType: "HTTPError" })], checks: noChecks })).toBeNull();
  });

  it("explains a failed run whose only step error was recovered by a later identical success", () => {
    const spans = [
      tool("a", 1, { errorType: "HTTPError", errorMessage: "404 not found", output: "" }),
      tool("b", 2),
    ];
    const result = investigateRun({ summary: failedRun, spans, checks: noChecks })!;
    expect(result).not.toBeNull();
    expect(result.confirmed.join(" ")).toContain("recorded as failed");
    expect(result.confirmed.join(" ")).toContain("successful retry");
    expect(result.confirmed.join(" ")).toContain("do not explain the failed status");
    expect(result.missing.join(" ")).toContain("end state or error");
    expect(result.prompt).toContain("successful retry");
  });

  it("does not suggest adding a check when older check results were not read", () => {
    const result = investigateRun({ summary: failedRun, spans: [llm("a", 1)], checks: { failed: [], passed: [], incomplete: true } })!;
    expect(result.missing).toContain("Older check results were not read, so more checks may have failed.");
    expect(result.next.join(" ")).not.toContain("Add a pass or fail check");
    const plain = investigateRun({ summary: failedRun, spans: [llm("a", 1)], checks: noChecks })!;
    expect(plain.next.join(" ")).toContain("Add a pass or fail check");
  });

  it("treats a failed check as a failed run and reports it as confirmed evidence", () => {
    const result = investigateRun({ summary: { runId: "r", errorCount: 0 }, spans: [llm("a", 1)], checks: { failed: ["answers refund policy"], passed: [] } })!;
    expect(result.confirmed.join(" ")).toContain('"answers refund policy" failed');
    expect(result.prompt).toContain("answers refund policy");
  });

  it("lists every failed check for a recovered run in the intro, the confirmed section and the prompt", () => {
    const result = investigateRun({ summary: { runId: "r", errorCount: 1, recovered: true, status: "completed" }, spans: [llm("a", 1)], checks: { failed: ["accuracy", "tone"], passed: ["format"] } })!;
    for (const name of ["accuracy", "tone"]) {
      expect(result.intro).toContain(`"${name}"`);
      expect(result.confirmed.join(" ")).toContain(`The check "${name}" failed on this run.`);
      expect(result.prompt).toContain(`"${name}"`);
    }
    expect(result.confirmed.join(" ")).toContain('The check "format" passed');
    expect(result.missing.join(" ")).not.toContain("Older check results");
  });

  it("says older check results were not read when the check read was cut off", () => {
    const result = investigateRun({ summary: { runId: "r", errorCount: 0 }, spans: [llm("a", 1)], checks: { failed: ["accuracy"], passed: [], incomplete: true } })!;
    const sentence = "Older check results were not read, so more checks may have failed.";
    expect(result.missing).toContain(sentence);
    expect(result.prompt).toContain(sentence);
  });

  it("redacts credentials in check names and keeps colliding or empty names as separate checks", () => {
    const first = `ghp_${"a".repeat(24)}`;
    const second = `ghp_${"b".repeat(24)}`;
    const result = investigateRun({ summary: { runId: "r", errorCount: 0 }, spans: [llm("a", 1)], checks: { failed: [first, second, "   "], passed: [] } })!;
    expect(result.prompt).not.toContain("ghp_");
    expect(JSON.stringify(result)).not.toContain("ghp_");
    expect(result.confirmed.filter((line) => line.includes("failed on this run"))).toHaveLength(3);
  });

  it("reports a summary error count that no captured step explains", () => {
    const result = investigateRun({ summary: { ...failedRun, errorCount: 2 }, spans: [llm("a", 1)], checks: noChecks })!;
    expect(result.confirmed.join(" ")).toMatch(/counts 2 errors.*no captured step/);
  });

  it("covers both a failed tool step and a failed check in the prompt and the panel, without linking them", () => {
    const spans = [
      llm("a", 1, { input: '{"q":"Update address"}', output: '{"tool":"update_address"}' }),
      tool("b", 2, { toolName: "update_address", input: '{"id":3001,"zip":"00000"}', output: "", errorType: "ValidationError", errorMessage: "zip code 00000 is not valid" }),
      llm("c", 3, { output: "Done, address updated." }),
    ];
    const result = investigateRun({ summary: failedRun, spans, checks: { failed: ["accuracy"], passed: [] } })!;
    expect(result.prompt).toContain("Execution:");
    expect(result.prompt).toContain("Outcome:");
    expect(result.prompt).toContain("update_address");
    expect(result.prompt).toContain("ValidationError");
    expect(result.prompt).toMatch(/is not valid/);
    expect(result.prompt).toContain('"accuracy"');
    expect(result.prompt).not.toContain("00000");
    expect(result.prompt).toContain("The trace does not show whether the failed step caused the failed check");
    expect(result.prompt).toContain("Check whether the final answer relied on the failed step");
    expect(result.confirmed.join(" ")).toContain("update_address");
    expect(result.missing.join(" ")).toContain("relationship between them is not known");
    expect(text(result)).not.toContain("00000");
    // A check-only run keeps its prompt.
    const checkOnly = investigateRun({ summary: { runId: "r", errorCount: 0 }, spans: [llm("a", 1)], checks: { failed: ["accuracy"], passed: [] } })!;
    expect(checkOnly.prompt).not.toContain("Execution:");
    expect(checkOnly.prompt).not.toContain("separate findings");
  });

  it("redacts a credential with a digit run in a failed step error before numbers are hidden", () => {
    const key = ["sk", "proj", "abc123456defGHIjklMNOpqr"].join("-");
    const spans = [tool("b", 2, { toolName: "update_address", output: "", errorType: `Err_${key}`, errorMessage: `bad key ${key} for account 12345678` })];
    const result = investigateRun({ summary: failedRun, spans, checks: { failed: ["accuracy"], passed: [] } })!;
    expect(text(result)).not.toMatch(/abc123456|defGHI|jklMNOpqr|abc\[number\]/);
    expect(text(result)).toContain("[number]");
  });

  it("states execution and outcome once in the prompt and says how many failed steps are not listed", () => {
    const failing = [1, 2, 3, 4, 5].map((n) => tool(`f${n}`, n, { toolName: `step_${n}`, output: "", errorType: "HTTPError", errorMessage: "boom" }));
    const result = investigateRun({ summary: failedRun, spans: failing, checks: { failed: ["accuracy"], passed: [] } })!;
    const count = (needle: string) => result.prompt.split(needle).length - 1;
    expect(result.intro).not.toContain("covers the check result");
    expect(count("The trace does not show whether the failed step caused")).toBe(1);
    expect(count('The step "step_1" failed')).toBe(1);
    expect(count('The check "accuracy" failed on this run.')).toBe(1);
    expect(result.confirmed).toContain("And 2 more failed steps.");
    expect(count("And 2 more failed steps.")).toBe(1);
    expect(result.confirmed.join(" ")).toContain('The step "step_1" failed');
  });

  it("flags identical tool calls only when inputs and outputs are captured and equal", () => {
    const same = investigateRun({ summary: failedRun, spans: [tool("a", 1), tool("b", 2, { input: '{ "q": "refund" }' }), tool("c", 3)], checks: noChecks })!;
    expect(same.confirmed.join(" ")).toContain("called search 3 times with the same input and got the same result");
    // Polling whose result changes is not a loop.
    const polling = [tool("a", 1, { output: '{"state":"pending"}' }), tool("b", 2, { output: '{"state":"running"}' }), tool("c", 3, { output: '{"state":"done"}' })];
    expect(text(investigateRun({ summary: failedRun, spans: polling, checks: noChecks }))).not.toContain("same result each time");
  });

  it("never treats redacted, truncated, empty or unrecorded payloads as equal", () => {
    for (const extra of [{ output: "[REDACTED]" }, { output: "partial result truncated" }, { output: "partial result..." }, { output: "partial result…" }, { input: "" }, { contentRecorded: false }] as Partial<InvestigationSpan>[]) {
      const spans = [tool("a", 1, extra), tool("b", 2, extra), tool("c", 3, extra)];
      expect(text(investigateRun({ summary: failedRun, spans, checks: noChecks }))).not.toContain("same result each time");
    }
  });

  it("treats three pending get_job_status calls a minute apart as polling, never as a result that must differ", () => {
    const pending = { toolName: "get_job_status", input: '{"job":"j1"}', output: '{"status":"pending"}' };
    const result = investigateRun({ summary: failedRun, spans: [tool("a", 0, pending), tool("b", 60, pending), tool("c", 120, pending)], checks: noChecks })!;
    expect(result.possible.join(" ")).toContain("polling");
    const all = text(result).toLowerCase();
    expect(all).not.toMatch(/each call gets a new|every response|different result|new input or result/);
    expect(all).not.toContain("not have used the result");
  });

  it("keeps different tools apart when their names scrub to the same label", () => {
    const names = ["A", "B", "C"].map((x) => `lookup_ghp_${x.repeat(24)}ABCDEF`);
    const spans = names.map((toolName, i) => tool(`s${i}`, i + 1, { toolName }));
    const result = investigateRun({ summary: failedRun, spans, checks: noChecks })!;
    expect(text(result)).not.toMatch(/called \S+ 3 times|same input and got the same/);
    expect(text(result)).not.toMatch(/ghp_|ABCDEF/);
    const same = investigateRun({ summary: failedRun, spans: [1, 2, 3].map((i) => tool(`t${i}`, i, { toolName: names[0] })), checks: noChecks })!;
    expect(same.confirmed.join(" ")).toMatch(/called lookup_\S+ 3 times with the same input/);
    expect(text(same)).not.toMatch(/ghp_|ABCDEF/);
  });

  it("tells the reader to compare a set of runs, never that one rerun proves a fix", () => {
    const result = investigateRun({ summary: failedRun, spans: [llm("a", 1)], checks: { failed: ["grounded"], passed: [] } })!;
    const verify = result.verify.join(" ");
    expect(verify).toMatch(/set of runs \(about 20\)/);
    expect(verify).toMatch(/before and after/);
    expect(verify).not.toMatch(/passes on the rerun/);
  });

  it("reads outputs that end in an ellipsis as unknown, not identical", () => {
    const cut = { output: "The first part of the answer..." };
    const result = investigateRun({ summary: failedRun, spans: [tool("a", 1, cut), tool("b", 2, cut), tool("c", 3, cut)], checks: noChecks })!;
    expect(text(result)).not.toContain("same result each time");
    expect(result.missing.join(" ")).toContain("cannot be compared");
  });

  it("does not call an earlier refusal final when the last model output was not captured", () => {
    const spans = [llm("a", 1, { metadata: '{"finish_reason":"refusal"}' }), llm("b", 2, { output: "" })];
    const result = investigateRun({ summary: failedRun, spans, checks: noChecks })!;
    expect(result.missing.join(" ")).toContain("final model answer is not recorded");
    expect(result.confirmed.join(" ")).toContain("An earlier model call recorded a refusal, but the final answer is not recorded");
    expect(text(result)).not.toMatch(/last captured model output is a recorded refusal|final model answer was a refusal|run ended in a refusal/);
  });

  describe("untrusted trace text", () => {
    const secret = (n: number) => `ghp_${String(n).repeat(24).slice(0, 24)}ABCDEF`;
    const secrets = [1, 2, 3, 4, 5, 6, 7, 8].map(secret);
    const leaky = () => {
      const metadata = JSON.stringify({ status: "cancelled", note: secrets[4] });
      const spans: InvestigationSpan[] = [
        tool("a", 1, { spanId: `span_${secrets[0]}`, toolName: `tool_${secrets[1]}`, metadata, input: `{"k":"${secrets[5]}"}`, errorMessage: secrets[2] }),
        tool("b", 2, { spanId: "b", toolName: `tool_${secrets[1]}`, metadata, input: `{"k":"${secrets[5]}"}`, errorMessage: secrets[2] }),
        tool("c", 3, { spanId: "c", toolName: `tool_${secrets[1]}`, metadata, input: `{"k":"${secrets[5]}"}`, errorMessage: secrets[2] }),
        llm("d", 4, { modelId: `model_${secrets[3]}`, metadata: '{"finish_reason":"refusal"}', output: secrets[6] }),
      ];
      return investigateRun({
        summary: { runId: `run_${secrets[7]}`, traceName: `agent ${secrets[0]}`, errorCount: 1 },
        spans,
        checks: { failed: [`check ${secrets[2]}`], passed: [`passed ${secrets[4]}`] },
      })!;
    };

    it("never shows a credential in any section or in the copy prompt", () => {
      const result = leaky();
      for (const s of secrets) {
        expect(JSON.stringify(result.sections)).not.toContain(s);
        expect(result.intro).not.toContain(s);
        expect(result.prompt).not.toContain(s);
      }
      expect(result.prompt).toContain("REDACTED");
    });

    it("scrubs a credential in the stored status, a check name or the run id before it can be clipped", () => {
      const long = `${"x".repeat(150)} ${secrets[0]}`;
      const result = investigateRun({ summary: { runId: long, traceName: long, errorCount: 1 }, spans: [], checks: { failed: [`${"y".repeat(100)} ${secrets[1]}`], passed: [] } })!;
      expect(`${result.prompt}${JSON.stringify(result.sections)}${result.intro}`).not.toMatch(/ghp_|ABCDEF/);
    });

    it("puts the untrusted notice in the copy prompt once", () => {
      const result = leaky();
      expect(result.prompt.split(UNTRUSTED_TRACE_NOTICE)).toHaveLength(2);
      expect(JSON.stringify(result.sections)).not.toContain(UNTRUSTED_TRACE_NOTICE);
    });
  });

  describe("panel and fix prompt agree", () => {
    const failedSpans = (spans: InvestigationSpan[]): FixPromptSpan[] =>
      spans.map((span) => ({ ...span, input: span.input ?? "", output: span.output ?? "", modelId: span.modelId ?? "", toolName: span.toolName ?? "", errorType: "", errorMessage: "", parentSpanId: "root" }));

    it("states a quick repeated call the same way", () => {
      const spans = [tool("a", 1), tool("b", 2), tool("c", 3)];
      const statement = classifyRepeatedCalls(spans).find((item) => item.kind === "identical_repeat")!.statement;
      expect(investigateRun({ summary: failedRun, spans, checks: noChecks })!.confirmed).toContain(statement);
      expect(fixPromptForRun("failed", failedSpans(spans))).toContain(statement);
    });

    it("states a final refusal the same way", () => {
      const spans = [llm("a", 1), llm("b", 2, { metadata: '{"finish_reason":"refusal"}' })];
      const statement = classifyRefusal(spans).find((item) => item.kind === "final_refusal")!.statement;
      expect(investigateRun({ summary: failedRun, spans, checks: noChecks })!.confirmed).toContain(statement);
      expect(fixPromptForRun("failed", failedSpans(spans))).toContain(statement);
    });

    it("states an earlier refusal with an unrecorded final answer the same way", () => {
      const spans = [llm("a", 1, { metadata: '{"finish_reason":"refusal"}' }), llm("b", 2, { output: "" })];
      const said = "An earlier model call recorded a refusal, but the final answer is not recorded";
      expect(investigateRun({ summary: failedRun, spans, checks: noChecks })!.confirmed.join(" ")).toContain(said);
      expect(fixPromptForRun("failed", failedSpans(spans))).toContain(said);
    });

    it("offers no repeat finding in either place for polling", () => {
      const pending = { toolName: "get_job_status", input: '{"job":"j1"}', output: '{"status":"pending"}' };
      const spans = [tool("a", 0, pending), tool("b", 60, pending), tool("c", 120, pending)];
      expect(fixPromptForRun("failed", failedSpans(spans))).toBeNull();
      expect(text(investigateRun({ summary: failedRun, spans, checks: noChecks }))).not.toContain("may not have used the earlier result");
    });
  });

  it("frames a recorded refusal as an outcome to handle, never something to get around", () => {
    const result = investigateRun({ summary: failedRun, spans: [llm("a", 1), llm("b", 2, { metadata: '{"finish_reason":"refusal"}' })], checks: noChecks })!;
    expect(result.confirmed.join(" ")).toContain("The final model answer was a refusal, recorded in the trace.");
    expect(result.prompt).toMatch(/Do not (reword|change).*to get around/);
    expect(result.prompt.toLowerCase()).not.toMatch(/bypass the refusal|jailbreak|avoid the refusal/);
  });

  it("only counts a refusal when it is the last captured model output", () => {
    const result = investigateRun({ summary: failedRun, spans: [llm("a", 1, { metadata: '{"finish_reason":"refusal"}' }), llm("b", 2)], checks: noChecks })!;
    expect(text(result)).not.toContain("final model answer was a refusal");
  });

  it("reports error-like status fields recorded on steps", () => {
    const result = investigateRun({ summary: failedRun, spans: [tool("a", 1, { metadata: '{"status":"cancelled"}' }), tool("b", 2, { toolName: "fetch", metadata: '{"http.status_code":503}' })], checks: noChecks })!;
    expect(result.confirmed.join(" ")).toContain('search recorded status "cancelled"');
    expect(result.confirmed.join(" ")).toContain("fetch recorded status code 503");
  });

  it("names missing instrumentation instead of guessing a cause", () => {
    const result = investigateRun({ summary: failedRun, spans: [tool("a", 1, { output: "" }), llm("b", 2, { output: "" })], checks: noChecks })!;
    expect(result.missing.join(" ")).toContain("No step in this run captured an output");
    expect(result.missing.join(" ")).toContain("No evaluation or outcome check has scored this run");
    expect(investigateRun({ summary: failedRun, spans: [], checks: "loading" })!.missing.join(" ")).toContain("No steps were captured");
    expect(investigateRun({ summary: failedRun, spans: [llm("a", 1)], checks: "unavailable" })!.missing.join(" ")).toContain("Check results are not available");
  });

  it("never names a root cause and keeps side effects guarded", () => {
    const result = investigateRun({ summary: failedRun, spans: [tool("a", 1), tool("b", 2), tool("c", 3)], checks: noChecks })!;
    for (const line of result.possible) expect(line).toMatch(/\b(may|might|could)\b/);
    expect(result.next.join(" ")).toMatch(/idempotent|safe to run twice/);
    expect(text(result)).not.toMatch(/root cause is|caused by/i);
  });

  it("builds the copy prompt from the displayed sections, in order, without em dashes", () => {
    const result = investigateRun({ summary: failedRun, spans: [tool("a", 1), tool("b", 2), tool("c", 3)], checks: { failed: ["grounded"], passed: [] } })!;
    const order = ["Confirmed evidence", "Possible explanations", "Missing evidence", "Recommended next investigation", "How to verify a correction"];
    expect(result.sections.map((section) => section.title)).toEqual(order);
    let from = 0;
    for (const section of result.sections) {
      const index = result.prompt.indexOf(`${section.title}:`, from);
      expect(index).toBeGreaterThanOrEqual(from);
      for (const item of section.items) expect(result.prompt).toContain(`- ${item}`);
      from = index;
    }
    expect(result.prompt).toContain("run_1");
    expect(text(result)).not.toContain("—");
  });

  describe("execution and outcome stay separate", () => {
    const refundFailed = { failed: ["refund amount"], passed: [] };

    it("a completed run with a failed check is not described as a run with no step error", () => {
      const result = investigateRun({ summary: { runId: "r", errorCount: 0, status: "completed" }, spans: [llm("a", 1)], checks: refundFailed })!;
      expect(result.heading).toBe("Check failed");
      expect(result.intro).toContain("Execution completed.");
      expect(result.intro).toContain('"refund amount" failed');
      expect(text(result)).not.toMatch(/no captured step recorded an error|errors? (was|were) raised|Run failed without/);
      expect(result.next.join(" ")).toContain("refund amount");
      expect(result.prompt).toContain('"refund amount"');
      expect(result.prompt).not.toContain("No captured step recorded an error");
    });

    it("recovery does not erase a failed check, and keeps the recovery context", () => {
      const result = investigateRun({ summary: { runId: "r", errorCount: 0, status: "completed", recovered: true }, spans: [llm("a", 1)], checks: refundFailed })!;
      expect(result.intro).toContain("recovered");
      expect(result.intro).toContain('"refund amount" failed');
      expect(result.prompt).toContain("recovered");
    });

    it("a recovered run with no failed check still shows nothing", () => {
      expect(investigateRun({ summary: { runId: "r", errorCount: 0, recovered: true }, spans: [llm("a", 1)], checks: { failed: [], passed: ["grounded"] } })).toBeNull();
    });

    it("a failed step does not hide a separate failed check", () => {
      const result = investigateRun({ summary: { runId: "r", errorCount: 1, status: "failed" }, spans: [tool("a", 1, { errorType: "HTTPError" })], checks: refundFailed })!;
      expect(result.intro).toContain("step fix");
      expect(result.confirmed.join(" ")).toContain('"refund amount" failed');
      expect(text(result)).not.toContain("no captured step carries an error");
    });

    it("lists a failed check before a passed one and caveats the passed one", () => {
      const result = investigateRun({ summary: { runId: "r", errorCount: 0 }, spans: [llm("a", 1)], checks: { failed: ["tone"], passed: ["grounded"] } })!;
      const confirmed = result.confirmed.join(" ");
      expect(confirmed.indexOf('"tone"')).toBeLessThan(confirmed.indexOf('"grounded"'));
      expect(confirmed).toContain("only what that check measures");
    });

    it("shows a failed check on a running or unknown run without claiming the run failed", () => {
      for (const status of ["running", undefined]) {
        const result = investigateRun({ summary: { runId: "r", errorCount: 2, status }, spans: [llm("a", 1)], checks: refundFailed })!;
        expect(result.heading).toBe("Check failed");
        expect(result.confirmed.join(" ")).toContain('"refund amount" failed');
        expect(text(result)).not.toMatch(/Run failed|Execution failed|This run failed|counts 2 errors/);
      }
    });

    it("does not call a run failed from an error count while its stored status is unknown", () => {
      expect(investigateRun({ summary: { runId: "r", errorCount: 3 }, spans: [llm("a", 1)], checks: "loading" })).toBeNull();
      expect(investigateRun({ summary: { runId: "r", errorCount: 3 }, spans: [llm("a", 1)], checks: noChecks })).toBeNull();
    });

    it("never claims no checks while they load", () => {
      expect(investigateRun({ summary: { runId: "r", errorCount: 0, status: "completed" }, spans: [llm("a", 1)], checks: "loading" })).toBeNull();
      const loading = investigateRun({ summary: { runId: "r", errorCount: 0, status: "failed" }, spans: [llm("a", 1)], checks: "loading" })!;
      expect(text(loading)).not.toContain("No evaluation or outcome check has scored");
    });
  });
});
