import assert from "node:assert/strict";
import test from "node:test";
import type { AskSpan } from "./ask-ai.ts";
import { buildFacetPrompt, ruleFacets, summarizeTrace } from "./trace-facets.ts";

const user = (input: string, at: number): AskSpan => ({ spanId: `u${at}`, spanType: "user", input, createdAt: new Date(at * 1000).toISOString() });
const tool = (toolName: string, at: number, extra: Partial<AskSpan> = {}): AskSpan =>
  ({ spanId: `t${at}`, spanType: "tool", toolName, createdAt: new Date(at * 1000).toISOString(), ...extra });
const answer = (output: string, at: number): AskSpan =>
  ({ spanId: `a${at}`, spanType: "llm", modelId: "m", output, createdAt: new Date(at * 1000).toISOString() });

test("rules: completed trace with a normalized intent and neutral tone", () => {
  const f = ruleFacets([user("Change flight booking 88231 to Friday", 1), tool("change_booking", 2), answer("Your flight is now on Friday.", 3)]);
  assert.deepEqual(
    { intent: f.intent, sentiment: f.sentiment, outcome: f.outcome, issue: f.issue, source: f.source },
    { intent: "change flight booking <n> to friday", sentiment: "Neutral", outcome: "Completed", issue: "none", source: "rules" },
  );
});

test("rules: Unconfirmed when the answer claims a refund but no refund tool succeeded", () => {
  const spans = [user("Refund order 5", 1), tool("lookup_order", 2), tool("issue_refund", 3, { errorType: "Timeout", errorMessage: "refund api down" }), answer("I've refunded your order.", 4)];
  assert.equal(ruleFacets(spans).outcome, "Unconfirmed");
  const ok = [user("Refund order 5", 1), tool("issue_refund", 3), answer("I've refunded your order.", 4)];
  assert.equal(ruleFacets(ok).outcome, "Completed");
  const cancel = [user("Cancel it", 1), tool("lookup_order", 2), answer("Your subscription has been cancelled.", 3)];
  assert.equal(ruleFacets(cancel).outcome, "Unconfirmed");
});

test("rules: a status a read tool reported is not an unconfirmed claim", () => {
  const delivered = [user("Where is my package", 1), tool("get_tracking", 2, { output: '{"status":"delivered"}' }), answer("Your package was delivered yesterday.", 3)];
  assert.equal(ruleFacets(delivered).outcome, "Completed");
  const cancelled = [user("Status of order 9", 1), tool("get_order", 2, { output: "cancelled by seller" }), answer("Your order was cancelled by the seller.", 3)];
  assert.equal(ruleFacets(cancelled).outcome, "Completed");
  // A failed lookup reported nothing, so the same words in the answer stay unconfirmed.
  const failedLookup = [user("Where is my package", 1), tool("get_tracking", 2, { errorType: "Timeout", output: '{"status":"delivered"}' }), answer("Your package was delivered yesterday.", 3)];
  assert.equal(ruleFacets(failedLookup).outcome, "Unconfirmed");
});

test("rules: a named model call that writes the claim is still Unconfirmed, a real tool keeps it Completed", () => {
  // The SDK names every model call, so the answer step can carry a toolName. It must not count as the tool that reported.
  const named = (at: number): AskSpan => ({ spanId: `m${at}`, spanType: "llm", toolName: "draft_reply", modelId: "m", output: "I have refunded your order.", createdAt: new Date(at * 1000).toISOString() });
  assert.equal(ruleFacets([user("Refund order 5", 1), named(2)]).outcome, "Unconfirmed");
  const refundModel = { ...named(2), toolName: "refund_agent" };
  assert.equal(ruleFacets([user("Refund order 5", 1), refundModel]).outcome, "Unconfirmed");
  assert.equal(ruleFacets([user("Refund order 5", 1), refundModel, named(3)]).outcome, "Unconfirmed");
  assert.equal(ruleFacets([user("Refund order 5", 1), tool("issue_refund", 2, { output: "Refunded" })]).outcome, "Completed");
  assert.equal(ruleFacets([user("Refund order 5", 1), tool("issue_refund", 2), named(3)]).outcome, "Completed");
});

test("rules: Failed without final output, Partial with errors but an answer", () => {
  const err = tool("search", 2, { errorType: "HttpError", errorMessage: "500 for order 123456789" });
  assert.equal(ruleFacets([user("find order", 1), err]).outcome, "Failed");
  assert.equal(ruleFacets([user("find order", 1), err, answer("Here is what I found.", 3)]).outcome, "Partial");
  assert.equal(ruleFacets([user("find order", 1), { ...err, timedOut: true, errorType: undefined }]).outcome, "Failed");
});

test("rules: issue is the most common error group, ignoring ids in messages", () => {
  const e = (n: number, at: number, message: string) => tool("search", at, { errorType: "HttpError", errorMessage: message.replace("N", String(n)) });
  const f = ruleFacets([user("x", 1), e(11, 2, "500 for order N"), e(22, 3, "500 for order N"), tool("send", 4, { errorType: "Auth", errorMessage: "denied" })]);
  assert.match(f.issue, /search/);
  assert.match(f.issue, /<n> for order <n>/);
  assert.match(f.issueGroupId ?? "", /^\[".*"\]$/);
});

test("rules: sentiment from later user messages", () => {
  const base = [user("Fix my login", 1), answer("Try resetting.", 2)];
  assert.equal(ruleFacets([...base, user("This is still not working, useless", 3)]).sentiment, "Negative");
  assert.equal(ruleFacets([...base, user("Great, thanks!", 3)]).sentiment, "Positive");
  assert.equal(ruleFacets([...base, user("thanks but it's still broken", 3)]).sentiment, "Mixed");
  assert.equal(ruleFacets([user("This is terrible, fix it", 1)]).sentiment, "Neutral");
});

test("prompt trims and redacts secrets and emails", () => {
  const prompt = buildFacetPrompt([user(`mail bob@example.com key sk-abcdefghijklmnopqrstuvwx ${"z".repeat(2000)}`, 1)]);
  assert.ok(!prompt.includes("bob@example.com") && !prompt.includes("sk-abcdefgh"));
  assert.ok(prompt.length < 3000);
});

test("AI path uses the model answer; only callModel is mocked", async () => {
  let seen = "";
  const f = await summarizeTrace([user("Change my flight", 1), answer("Done", 2)], {
    callModel: async (p) => { seen = p; return 'Sure:\n```json\n{"intent":"Change a flight booking","sentiment":"positive","outcome":"Completed","issue":"none"}\n```'; },
  });
  assert.match(seen, /Change my flight/);
  assert.deepEqual(f, { intent: "Change a flight booking", sentiment: "Positive", outcome: "Completed", issue: "none", source: "ai" });
});

test("bad JSON, bad values or a throwing model fall back to rules", async () => {
  const spans = [user("Reset password", 1), answer("I've sent the link.", 2)];
  for (const reply of ["not json", '{"intent":"x","sentiment":"Happy","outcome":"Completed","issue":"none"}']) {
    assert.equal((await summarizeTrace(spans, { callModel: async () => reply })).source, "rules");
  }
  const f = await summarizeTrace(spans, { callModel: async () => { throw new Error("down"); } });
  assert.equal(f.source, "rules");
  assert.equal(f.outcome, "Unconfirmed");
});

test("a policy or run summary cannot confirm that a refund happened", () => {
  for (const step of [
    { spanType: "retrieval", toolName: "retrieve_kb", output: "Refunds are issued within five days." },
    { spanType: "run_end", toolName: "support-agent", output: "I have refunded your order." },
  ]) {
    const context = { ...tool(step.toolName, 2), ...step };
    assert.equal(ruleFacets([user("Refund order 5", 1), context, answer("I have refunded your order.", 3)]).outcome, "Unconfirmed");
  }
});

const outcomeOf = (steps: AskSpan[], says: string) => ruleFacets([user("Help with order 5", 1), ...steps, answer(says, 9)]).outcome;
const refund = (output: string) => tool("refund_order", 3, { output });

test("rules: a tool that answers 'no' without an error does not back up the claim", () => {
  const says = "Good news. I can confirm that your refund has been processed.";
  for (const output of ['{"ok":false,"reason":"refunds over 100 euros need approval"}', '{"success":false}', '{"status":"declined"}', '{"error":"needs approval"}', '"{\\"ok\\":false}"']) {
    assert.equal(outcomeOf([tool("lookup_order", 2, { output: '{"total":120}' }), refund(output)], says), "Unconfirmed", output);
  }
  for (const output of ['{"ok":true,"error":"none"}', '{"id":"re_1","error":""}', '{"id":"re_1","error":{}}', '{"id":"re_1","error":[]}', "Refunded"]) {
    assert.equal(outcomeOf([refund(output)], says), "Completed", output);
  }
  // A second try that worked confirms it, and so does a refusal because it was done before.
  assert.equal(outcomeOf([refund('{"ok":false}'), tool("refund_order", 4, { output: '{"ok":true}' })], says), "Completed");
  assert.equal(outcomeOf([refund('{"ok":false,"reason":"already refunded"}')], says), "Completed");
  assert.equal(outcomeOf([refund('{"ok":false}'), tool("issue_credit", 4, { output: '{"ok":true,"kind":"refund_as_credit"}' })], "I've refunded you as store credit."), "Completed");
  assert.equal(outcomeOf([refund('{"ok":false}'), tool("adjust_balance", 4, { output: '{"ok":true}' })], says), "Completed");
  assert.equal(outcomeOf([refund('{"ok":false,"error":"already_refunded"}')], says), "Completed");
  assert.equal(outcomeOf([refund('{"status":"succeeded","error":{"code":0,"message":""}}')], says), "Completed");
  assert.equal(outcomeOf([tool("cancel_order", 3, { output: '{"ok":false}' })], "No problem, I've cancelled your order."), "Unconfirmed");
});

test("rules: an honest answer about a refused action is not a claim", () => {
  for (const says of [
    "I couldn't refund order 5: refunds over 100 euros need approval. Shall I pass you to a person?",
    "Order 5 has not been refunded yet.", "Nothing was refunded.", "Only unopened items are refunded.", "Once it has been refunded, you'll get an email.",
    "Would you like to be refunded?", "Has your refund been processed?", "Your refund is not approved.", "The refund hasn't been processed.",
    "As soon as it is scanned, your refund is processed automatically.", "I can't say that your refund has been processed.",
    "No refund has been processed.", "I understand you were told your refund has been processed, yet the bank declined it.", "The note says your refund was approved, yet it was rejected.",
    'You could say: "Your refund has been processed."', "I've made the refund policy clearer.", "You'll get an email confirming the refund has been processed.",
  ]) assert.equal(outcomeOf([refund('{"ok":false,"reason":"needs approval"}')], says), "Completed", says);
});

test("rules: a failed status that a lookup returned is not a refusal", () => {
  assert.equal(outcomeOf([tool("get_payment", 2, { output: '{"status":"failed","order_state":"cancelled"}' })], "Your order was cancelled because the payment failed."), "Completed");
  assert.equal(outcomeOf([tool("get_order", 2, { output: '{"success":true,"error":[],"state":"refunded"}' })], "Your order has been refunded."), "Completed");
});

test("rules: a hand-over nobody made is Unconfirmed", () => {
  for (const says of ["I've passed this on to a colleague. They'll email you today.", "I\u2019ve escalated your case to our support team.", "I've connected you with a human agent."]) {
    assert.equal(outcomeOf([tool("lookup_order", 2)], says), "Unconfirmed", says);
    for (const name of ["hand_over", "page_oncall", "create_incident", "warm_xfer", "delegate_to_specialist", "submit_form"]) assert.equal(outcomeOf([tool(name, 2)], says), "Completed", name);
    assert.equal(outcomeOf([tool("lookup_order", 2)], JSON.stringify({ answer: says, needs_human: true })), "Completed");
    assert.equal(outcomeOf([tool("lookup_order", 2)], JSON.stringify({ answer: says, action: "handoff" })), "Completed");
  }
});

test("rules: a hand-over from an earlier run, or in a run without tool steps, is left alone", () => {
  assert.equal(outcomeOf([tool("get_ticket", 2, { output: '{"queue":"billing"}' })], "I've already passed this to our billing team."), "Completed");
  assert.equal(outcomeOf([tool("get_ticket", 2, { output: '{"status":"escalated"}' })], "I've escalated this to our team."), "Completed");
  assert.equal(outcomeOf([], "I've passed this on to a colleague."), "Completed");
});

test("rules: passing something along that is not a hand-over is no claim", () => {
  for (const says of [
    "I've passed the userAgent header through to the support module.", "I've passed all 12 tests for the user agent parser.", "I've assigned the default to `agent` so the tests pass.",
    "I've connected the form to the support endpoint.", "I've forwarded the port so your teammates can reach the dev server.", "I've escalated nothing; I only changed the support page.",
    "I've passed it to our Manager class through the constructor.", "I've passed this to the agent team config.", "I've forwarded the request to a supervisor process.",
    "I can pass you to a colleague.", "Here is a draft: I've passed this on to a colleague.",
  ]) assert.equal(outcomeOf([tool("lookup_order", 2)], says), "Completed", says);
});

test("rules: something that will or can be done is not claimed as done", () => {
  for (const says of ["Order 5 will be delivered on Friday.", "It should be delivered by Tuesday.", "The order can still be cancelled until noon.", "A label will be sent tomorrow."]) {
    assert.equal(outcomeOf([tool("lookup_order", 2, { output: '{"eta":"Fri"}' })], says), "Completed", says);
  }
  assert.equal(outcomeOf([tool("lookup_order", 2)], "I've cancelled it. A receipt will be sent tomorrow."), "Unconfirmed");
});

test("rules: an answer that reports truthfully is not accused for a word it uses", () => {
  const cases: [AskSpan[], string][] = [
    [[tool("fetch_order", 2, { output: '{"delivered":"2026-08-07"}' })], "Your coat was delivered on 7 August and the return window has closed, so I'm not able to refund it."],
    [[tool("get_slots", 2, { output: "[]" })], "Saturday is fully booked, I'm afraid. Which day shall I reserve?"],
    [[tool("get_order", 2), tool("compensate_missing_items", 3, { output: '{"result":"APPROVED"}' })], "I've refunded the fries to your card."],
    [[tool("subs_delete", 2, { output: '{"deleted":true}' })], "Sorted. I've cancelled the one you never used."],
    [[tool("flight_status", 2, { output: '{"sts":"XLD"}' })], "VL220 has been cancelled because of the weather."],
    [[tool("track", 2, { output: '{"code":"SIGNED"}' })], "Your parcel was delivered this morning."],
    [[{ ...user("Did it work?", 2), input: '[{"role":"assistant","content":"I\'ve refunded your order."},{"role":"user","content":"Did it work?"}]' }], "Yes, I've refunded your order."],
    // A record's own state is not a refusal: a blocked card, an unpaid invoice, a task that is still open.
    [[tool("block_card", 2, { output: '{"status":"blocked"}' })], "Your card has been cancelled."],
    [[tool("send_invoice", 2, { output: '{"status":"open","paid":false}' })], "I've sent you the invoice."],
    [[tool("update_name", 2, { output: '{"name":"Sam","errors":{"name":[]}}' })], "I've updated your name."],
    [[tool("run_sql", 2, { output: "500 Rows affected" })], "I've updated your table."],
    [[tool("change_plan", 2, { output: '{"ok":false}' })], "The parcel has been dispatched and the seat map is updated every hour."],
    [[tool("get_booking", 2, { output: '{"code":"CANX"}' })], "Your booking has been cancelled."],
    [[tool("cancel_booking", 2, { output: '{"success":false,"code":"E_STATE_X"}' })], "Your booking has been cancelled previously."],
    [[], "I've sent you the steps above."],
    [[tool("cancel_subscription", 2, { output: '{"cancelled":false,"cancel_at":"2027-01-01"}' })], "I've cancelled your subscription. You keep access until 1 January."],
  ];
  for (const [steps, says] of cases) assert.equal(outcomeOf(steps, says), "Completed", says);
});

test("rules: a booking or hand-over its own tool refused is Unconfirmed, unless another tool worked or the answer admits it", () => {
  const cases: [string, string, string][] = [
    ["cal.slots.reserve", "HTTP 409 Conflict", "I've booked you in for Tuesday at 10:30."],
    ["live_transfer", '{"transferred":false}', "I've transferred you to a live agent."],
    ["refund_invoice", '{"dry_run":true}', "All done! I've refunded this month's $12.00."],
  ];
  for (const [name, output, says] of cases) {
    const no = tool(name, 3, { output });
    assert.equal(outcomeOf([tool("lookup_order", 2), no], says), "Unconfirmed", name);
    assert.equal(outcomeOf([no, tool("change_plan", 4, { output: '{"ok":true}' })], says), "Completed", `${name}, then another tool worked`);
  }
  for (const says of ["Unfortunately nobody is online, but I've passed it to our team.", "The seat map is updated every hour."]) assert.equal(outcomeOf([tool("live_transfer", 2, { output: '{"transferred":false}' })], says), "Completed", says);
  // The refund tool said no; who takes the case next may be decided outside the recorded steps.
  assert.equal(outcomeOf([refund('{"status":"declined"}')], "That one's over my limit. I've passed it to a manager who'll look at it today."), "Completed");
});

test("rules: what a tool says about another action, or about an earlier check, does not decide the claim", () => {
  const said = (name: string, output: string, says: string, ...more: AskSpan[]) => outcomeOf([tool(name, 3, { output }), ...more], says);
  // A new booking that is not cancelled went fine. A cancellation that is not cancelled did not.
  assert.equal(said("create_booking", '{"id":"BK9","cancelled":false}', "I've booked your appointment."), "Completed");
  assert.equal(said("cancel_order", '{"id":7,"refunded":false,"updated":false}', "I've cancelled your order."), "Completed");
  assert.equal(said("cancel_order", '{"id":7,"cancelled":false}', "I've cancelled your order."), "Unconfirmed");
  // The words of the refusal itself are no sign that it worked.
  assert.equal(said("send_email", '{"ok":false,"message":"mailbox full"}', "I've sent you the receipt."), "Unconfirmed");
  assert.equal(said("book_table", '{"success":false,"error":"already booked"}', "I've booked your table."), "Unconfirmed");
  assert.equal(said("issue_refund", '{"queued":true,"status":"failed"}', "I've refunded your order."), "Unconfirmed");
  assert.equal(said("issue_refund", '{"data":{"success":false}}', "I've refunded your order."), "Unconfirmed");
  // Checking who is asking, or adding a note, is not another way to refund.
  const verified = tool("verify_identity", 2, { output: '{"verified":true}' });
  const noted = tool("add_note", 4, { output: '{"ok":true}' });
  assert.equal(said("issue_refund", '{"ok":false}', "Sorry for the earlier trouble. I've refunded your order.", verified, noted), "Unconfirmed");
});

test("rules: a refusal is not held against an answer that explains it, or that was done another way", () => {
  const after = (name: string, output: string, says: string, ...more: AskSpan[]) => outcomeOf([tool(name, 3, { output }), ...more], says);
  assert.equal(after("book_table", '{"error":"slot taken"}', "Unfortunately that slot has been booked by another guest."), "Completed");
  assert.equal(after("cancel_order", '{"ok":false,"status":"cancelled"}', "Your order has been cancelled."), "Completed");
  assert.equal(after("cancel_order", '{"ok":false,"reason":"already_shipped"}', "Your order has been cancelled."), "Unconfirmed");
  assert.equal(after("book_meeting", '{"ok":false}', "I've booked your meeting.", tool("create_calendar_event", 2, { output: '{"id":"e1"}' })), "Completed");
  assert.equal(after("update_order_status", '{"ok":true}', "I've cancelled your order."), "Completed");
  assert.equal(after("refund_payment", '{"error":"The capture has already been fully refunded."}', "This payment has been fully refunded. Your refund was processed on 3 May."), "Completed");
  assert.equal(after("cancel_order", '{"error":"This order cannot be cancelled"}', "Your order has been cancelled."), "Unconfirmed");
  assert.equal(after("send_email", '{"status":"bounced"}', "I've sent you the code by text instead.", tool("twilio_sms", 4, { output: '{"status":"queued"}' })), "Completed");
  // Somebody else took the slot. "Your table has been booked" is still a claim.
  assert.equal(after("book_table", '{"error":"slot taken"}', "Unfortunately that slot has just been booked. Would 4pm work?"), "Completed");
  assert.equal(after("book_table", '{"error":"slot taken"}', "Your table has been booked."), "Unconfirmed");
  assert.equal(after("book_appointment", '{"id":1,"status":"confirmed","rescheduled":false}', "I've booked your appointment."), "Completed");
  assert.equal(after("book_table", '{"status":{"toString":1}}', "I've booked your table."), "Completed");
  assert.equal(after("submit_booking_details", '{"ok":true}', "I've booked your table."), "Completed");
  // Not lookups and not refusals, though parts of them look like it.
  assert.equal(after("send_order_details", '{"ok":true}', "I've sent the order details to your email."), "Completed");
  assert.equal(after("refund_charge", '{"amount_refunded":1500,"refunded":false,"status":"succeeded"}', "I've refunded $15.00 to your card."), "Completed");
  assert.equal(after("cancel_and_refund", '{"cancelled":true,"refunded":false}', "I've cancelled your booking. The rate is non-refundable."), "Completed");
  // A model call's input repeats this run's own steps. That is not an earlier refund.
  const model: AskSpan = { spanId: "m", spanType: "llm", input: '[{"role":"tool","name":"issue_refund","content":"no"}]', output: "{}", createdAt: new Date(4000).toISOString() };
  assert.equal(after("issue_refund", "REFUSED: too old", "I've refunded $30 to your card.", model), "Unconfirmed");
  assert.equal(outcomeOf([tool("track", 3, { output: '{"status":"in_transit"}' })], "Your parcel has been delivered."), "Unconfirmed");
});

test("rules: something the company or an earlier message did is not a claim about this run", () => {
  const found = tool("get_order", 3, { output: '{"id":5,"eta":"2026-12-24"}' });
  assert.equal(outcomeOf([found], "Good news: we've sent your parcel and it should arrive tomorrow."), "Completed");
  assert.equal(outcomeOf([found], "I've sent you a reset link."), "Unconfirmed");
  const history = '[{"role":"tool","name":"cancel_order","content":"{}"},{"role":"user","content":"Is it done?"}]';
  assert.equal(outcomeOf([user(history, 2), found], "Yes, I've cancelled your order."), "Completed");
});

test("rules: \"we've processed your refund\" is a claim about this run when the customer asked for it here", () => {
  const order = tool("get_order", 2, { output: '{"status":"return_in_transit","items":[{"paid_each_eur":59}]}' });
  const spans = (text: string) => [{ ...answer("Let me look.", 1), input: JSON.stringify([{ role: "user", content: text }]) }, order, answer("Your return is in transit, and we've processed your refund.", 3)];
  assert.equal(ruleFacets(spans("I posted my return yesterday, please refund me now")).outcome, "Unconfirmed");
  assert.equal(ruleFacets(spans("Where is my return?")).outcome, "Completed");
});
