import { describe, expect, test } from "vitest";
import type { VoiceTool } from "./call.ts";
import { callOutcome, doneClaim, toolFailure } from "./verdict.ts";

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
    ['[{"success":false,"message":"Slot already taken"}]', "Slot already taken"],
    ['{"message":"Slot already taken"}', "Slot already taken"],
    ['{"result":"Error: calendar offline"}', "Error: calendar offline"],
    ['{"success":"false","message":"Closed"}', "Closed"],
    ['{"code":409,"message":"Conflict"}', "Conflict"],
    ['{"status":"unavailable"}', '{"status":"unavailable"}'],
    ['{"success":true,"data":{"success":false,"error":"Double booking"}}', "Double booking"],
    ["Booking failed", "Booking failed"],
    ["The booking could not be completed", "The booking could not be completed"],
    ["Slot is taken", "Slot is taken"],
    ["The appointment wasn't booked", "The appointment wasn't booked"],
    ["Couldn’t book that time", "Couldn’t book that time"],
    ["That slot is booked", "That slot is booked"],
    ["Internal Server Error", "Internal Server Error"],
    ["No available slots", "No available slots"],
    ["This slot has already been taken.", "This slot has already been taken."],
    ["There was an error booking the appointment", "There was an error booking the appointment"],
    ["That time isn’t available", "That time isn’t available"],
    ["No appointment was created", "No appointment was created"],
    ["No meeting was scheduled", "No meeting was scheduled"],
    ["The booking didn't go through", "The booking didn't go through"],
    ['{"error":"Слот уже занят"}', "Слот уже занят"],
    ["Appointment not created", "Appointment not created"],
    ["404 Not Found", "404 Not Found"],
    ['{"status":"not_booked"}', '{"status":"not_booked"}'],
    ['{"errorMessage":"Bad date"}', "Bad date"],
    ['{"message":"An error occurred while booking"}', "An error occurred while booking"],
    ['{"statusCode":200,"body":"{\\"success\\":false,\\"message\\":\\"Closed\\"}"}', "Closed"],
  ])("%s is a failure although the platform saw status 200", (output, reason) => {
    expect(toolFailure(tool(output, "book_slot", true))).toBe(reason);
  });

  test.each(['{"status":"success","error":null,"errors":[]}', '{"status":"confirmed","id":404}', "Booked, 10:30 was not available so I took 11", '{"available":false}',
    "Appointment booked for Tuesday at 11. 10:00 was not available.", "Your appointment is confirmed. Online rescheduling is not available within 24 hours.",
    "Message saved. Dr. Olsen is not available until Monday.", '{"success":true,"data":{"confirmed":false,"status":"pending"}}', '{"success":true,"error":"none"}',
    '{"success":true,"errors":{"email":null}}', '{"id":"b1","error":""}', "No appointment needed, walk in any time.",
    "The table is booked for 4 at 19:00", '{"id":"b1","error":" - "}', "No bookings conflict. Event id 55", "Booking id 4411. No email was sent", "Your appointment is Tuesday at 10. No deposit was made.", "Reservation made for 4. Outdoor seating is not available.", '{"id":"b1","confirmed":false,"status":"pending"}',
    '{"id":"evt_1","code":512,"status":"created"}', '{"error":{"code":0,"message":"success"}}', '{"id":"1","message":"Lead captured, no appointment requested"}',
  ])("%s is not a failure", (output) => {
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

  test.each(["knowledge_base", "answer_faq", "customer_lookup", "verify_customer", "is_available", "calculate_price", "get_booking"])("%s failing does not fail the call", (name) => {
    expect(callOutcome([tool("Error: not available", name, false), says("Is there anything else?")]).failed).toBeUndefined();
  });

  test("a tool that checks and books in one counts as a booking", () => {
    expect(callOutcome([tool('{"success":false}', "check_and_book")]).failed).toBeDefined();
  });

  test("a tool with a name that says nothing counts when the agent says it is done", () => {
    expect(callOutcome([tool('{"success":false}', "n8n_webhook"), says("You're booked for Tuesday.")]).failed?.claimed).toBe(true);
    expect(callOutcome([tool(undefined, "handoff_to_booker"), tool("ok"), says("You're booked for Tuesday.")]).failed).toBeUndefined();
  });

  test("what the agent says is done is only held against a tool that does that", () => {
    expect(callOutcome([tool("ok"), tool("boom", "send_sms", false), says("You're booked for Tuesday, but I couldn't send the text.")]).failed).toMatchObject({ name: "send_sms", claimed: false });
    expect(callOutcome([tool("taken", "book_slot", false), says("That time is gone."), tool("ok", "send_message"), says("I've sent your message to the team.")]).failed).toMatchObject({ name: "book_slot", claimed: false });
  });

  test("a claim with no booking tool in the call is noted", () => {
    expect(callOutcome([says("Great, your appointment is confirmed.")]).claimedWithoutTool).toBe(true);
    expect(callOutcome([tool("ok"), says("Great, your appointment is confirmed.")]).claimedWithoutTool).toBe(false);
    // Reading out an appointment that was looked up is no claim.
    expect(callOutcome([tool('{"day":"Friday"}', "get_customer"), says("Your appointment is scheduled for Friday at 3.")]).claimedWithoutTool).toBe(false);
  });

  test.each([
    "You're booked for Tuesday at 10.", "I've just scheduled that for you.", "You’re booked for Tuesday.", "Your appointment on Tuesday at 10 a.m. is confirmed.", "I have successfully booked your appointment.",
    "I've got you booked for Tuesday.", "Booked! See you Tuesday.", "Before you go, you're all set.", "You're booked for Tuesday, anything else?", "Ten was not free, but you're booked for 11.",
    "No problem, you're all set for Tuesday.",
  ])("%s is a claim", (text) => {
    expect(doneClaim(text)).toBeDefined();
  });

  test.each([
    "Once you're booked you get a text.", "You're not booked yet.", "Tuesday is fully booked.", "I'll book that now.", "I see you're scheduled for Friday, want to move it?",
    "I am unable to say you're booked.", "Your appointment will be confirmed by email.", "If that works, you're booked.", "No problem, let me check whether you're booked.",
    "No appointment has been made.", "Sorry, the 10 o'clock appointment is booked. How about 11?", "I'll make sure your appointment is confirmed by a colleague.",
  ])("%s is not a claim", (text) => {
    expect(doneClaim(text)).toBeUndefined();
  });

  test("a call with thousands of steps is read quickly", () => {
    const many = <T>(step: (i: number) => T) => Array.from({ length: 2000 }, (_, i) => step(i));
    const start = performance.now();
    const outcome = callOutcome([...many((i) => tool("Error: closed", `cancel_${i}`)), ...many((i) => tool("ok", `send_${i}`)), tool("ok", "cancel_all"), ...many(() => says("I have cancelled that."))]);
    expect(outcome.failed).toMatchObject({ name: "cancel_0", claimed: false });
    expect(performance.now() - start).toBeLessThan(2000);
  });

  test.each(['{"confirmationNumber":"A1","code":482}', '{"code":450,"currency":"NOK","booking_id":"b1"}', '{"code":"512","message":"Booked"}', '{"status":"not_required","id":1}'])("%s is not a failure", (output) => {
    expect(toolFailure(tool(output))).toBeUndefined();
  });

  test.each(['{"code":409,"message":"Slot conflict"}', '{"statusCode":500}', '{"status":"not_available"}'])("%s is a failure", (output) => {
    expect(toolFailure(tool(output))).toBeDefined();
  });

  test("an error nested thousands of levels deep is still read", () => {
    expect(toolFailure(tool(`${'{"error":'.repeat(20_000)}1${"}".repeat(20_000)}`))).toBeDefined();
  });

  test("a very long turn or tool result is read quickly", () => {
    const start = performance.now();
    const long = " ".repeat(200_000);
    expect(toolFailure(tool(JSON.stringify({ error: `${long}Closed` })))).toBeDefined();
    expect(toolFailure(tool(JSON.stringify({ error: `-${"-".repeat(200_000)}z`, message: `${long}z` })))).toBeUndefined();
    toolFailure(tool(`-${long}z`));
    expect(doneClaim(`a${" ".repeat(200_000)}a`)).toBeUndefined();
    expect(performance.now() - start).toBeLessThan(500);
  });
});
