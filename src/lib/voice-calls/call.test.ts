import { describe, expect, test } from "vitest";
import { callOutcome, claimsDone, toolFailure, type VoiceTool } from "./call.ts";

const tool = (output: string | undefined, name = "book_slot", succeeded?: boolean): VoiceTool => ({ kind: "tool", name, input: "{}", output, succeeded, startMs: 0, endMs: 0 });
const says = (text: string) => ({ kind: "turn" as const, speaker: "agent" as const, text, startMs: 0, endMs: 0 });

describe("a tool result", () => {
  test.each([
    ['{"success":false,"message":"Slot taken"}', "Slot taken"],
    ['{"status":"error","error":{"message":"Calendar offline"}}', "Calendar offline"],
    ['{"statusCode":500}', '{"statusCode":500}'],
    ['{"result":{"error":"No such staff member"}}', "No such staff member"],
    ["No result returned.", "No result returned."],
    ["That slot is already taken", "That slot is already taken"],
  ])("%s is a failure although the platform saw status 200", (output, reason) => {
    expect(toolFailure(tool(output, "book_slot", true))).toBe(reason);
  });

  test.each(['{"status":"success","error":null,"errors":[]}', '{"status":"confirmed","id":404}', "Booked, 10:30 was not available so I took 11", '{"available":false}'])("%s is not a failure", (output) => {
    expect(toolFailure(tool(output))).toBeUndefined();
  });

  test("a lookup that finds nothing free is an answer, a booking that does is a failure", () => {
    expect(toolFailure(tool("Tuesday is not available", "check_availability"))).toBeUndefined();
    expect(toolFailure(tool("Tuesday is not available", "bookAppointment"))).toBeDefined();
  });
});

describe("what the caller was left with", () => {
  test("a booking that failed and then went through is fine", () => {
    expect(callOutcome([tool("taken", "book_slot", false), tool("ok"), says("You're booked.")]).failed).toBeUndefined();
  });

  test("a failed booking counts without an English claim, and a failed lookup does not count", () => {
    expect(callOutcome([tool("opptatt", "book_time", false), says("Da er du booket.")]).failed).toMatchObject({ name: "book_time", reason: "opptatt", claimed: false });
    expect(callOutcome([tool("boom", "get_customer", false)]).failed).toBeUndefined();
  });

  test("a booking without an answer counts only when the agent says it is done", () => {
    expect(callOutcome([tool(undefined), says("You're all set for Tuesday.")]).failed?.reason).toMatch(/no result/);
    expect(callOutcome([tool(undefined), says("One moment.")]).failed).toBeUndefined();
  });

  test("a claim with no booking tool in the call is noted", () => {
    expect(callOutcome([says("Great, your appointment is confirmed.")]).claimedWithoutTool).toBe(true);
    expect(callOutcome([tool("ok"), says("Great, your appointment is confirmed.")]).claimedWithoutTool).toBe(false);
  });

  test.each([["You're booked for Tuesday at 10.", true], ["I've just scheduled that for you.", true], ["Once you're booked you get a text.", false], ["You're not booked yet.", false], ["Tuesday is fully booked.", false], ["I'll book that now.", false]])("%s", (text, claimed) => {
    expect(claimsDone(text)).toBe(claimed);
  });
});
