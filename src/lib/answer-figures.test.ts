import { describe, expect, it } from "vitest";
import { findFailedLookupReadAsNone, findOutdatedFigure, findWrongSum, findWrongWeekday } from "./answer-figures";

/** One tool step and the answer that follows it, whose input holds the question and what the tool returned. */
const run = (output: string, answer: string, ask = "") => [
  { spanId: "t", spanType: "tool", toolName: "lookup", input: "{}", output, createdAt: "2027-01-02T10:00:00.000Z" },
  { spanId: "a", spanType: "llm", input: `${ask} ${output}`, output: answer, createdAt: "2027-01-02T10:00:00.000Z" },
];

describe("findWrongSum", () => {
  it.each(["180.00 + 54.00 = 243.00", "Total: 2h15 + 1h15 + 1h10 + 45m = **6h45m**", "14 x $9 x 12 = $1,848", "$100 - $20 = $70", "8 \u00d7 20 GB = 180 GB"])("finds the wrong result in %s", (text) => {
    expect(findWrongSum(text)).not.toBeNull();
  });

  it.each([
    "\u20ac180.00 + \u20ac54.00 = **\u20ac234.00**", "14 x $9 x 12 = $1,512", "2h15 + 45 min = 3h", "1800 GBP * 1.31 = 2358 USD", "(1674 - 1240) / 1240 \u2248 35%", "434 / 1240 = 35%",
    "20 December + 30 days = 19 January", "Dec 20 + 30 = 19 January", "1/2 + 1/4 = 3/4", "2 x 500 ml = 1 L", "16 / 3 = 5 remainder 1", "1 000 + 500 = 1 500", "$100 - 10% = $90",
    "1,200 + 300 = 1.5k", "9 - 5 = 8 hours", "12:30 + 45 min = 13:15", "2 weeks + 3 days = 17 days", "5% \u00d7 760 = 38", "1.250 + 250 = 1.500", "2 \u00d7 (3 + 4) = 14",
    "Seats 1 - 10 users = $5", "Days 3 - 7 = 5 days", "Order #1234 - 2 items = $50", "1'200 + 300 = 1'500", "60 x 24 = 1 day", "30 + 30 = 1 hour", "100,000 x 5 = 5 lakh",
    "$30 x 3 = $81 after 10% off", "\u20ac20 + \u20ac5 = \u20ac30 including 20% VAT", "1 + 1 = 3 (buy two, get one free)",
    "The invoice says 180 + 54 = 243, which is wrong. The right total is 234.", "Your sheet has 180 + 54 = 243. It should be 234.", "You wrote 10 + 5 = 16, but it is 15.",
    "4 * $25 = $90 after your $10 credit", "23 + 3 = 2 (mod 24)", "1 + 1 = 10 in binary", "0x10 + 1 = 17",
  ])("leaves %s alone", (text) => {
    expect(findWrongSum(text)).toBeNull();
  });
});

it("does not blame an answer for a sum it was given", () => {
  expect(findWrongSum("Your sheet: 180 + 54 = 243.", ["Check my sheet: 180+54 = 243"])).toBeNull();
});

describe("findWrongWeekday", () => {
  it("finds a weekday and a date that do not belong together", () => {
    expect(findWrongWeekday(run("Booked 2027-01-04", "See you on Monday, January 9."))?.said).toBe("Monday, January 9");
    expect(findWrongWeekday(run("ok", "It is on Tue 2027-01-06."))).not.toBeNull();
  });
  it("leaves dates that fit this year or the next", () => {
    expect(findWrongWeekday(run("Booked 2027-01-04", "See you on Monday, January 4, or Wednesday 6 January 2027."))).toBeNull();
    expect(findWrongWeekday(run("ok", "The offer ends on Saturday 1 January."))).toBeNull();
  });
  it.each(["Monday, 5 January 2027 is not possible: 5 January is a Tuesday.", "Open Monday to Saturday, December 1 to 24.", "Mon\u2013Sat, Dec 24 closes early."])("leaves %s alone", (answer) => {
    expect(findWrongWeekday(run("2027-01-04", answer))).toBeNull();
  });
});

describe("findOutdatedFigure", () => {
  const old = '{"pages":[{"title":"Returns","text":"Return within 60 days.","note":"Replaced on 2026-10-01 by another page."}]}';
  it("finds a figure that only an outdated record holds", () => {
    expect(findOutdatedFigure(run(old, "You have 60 days to return it."))?.tool.spanId).toBe("t");
    expect(findOutdatedFigure(run('{"rate":1.31,"source":"cached copy, feed offline"}', "At 1.31 that is 2,358 USD."))).not.toBeNull();
  });
  it.each([["Faulty items are replaced with new ones within 30 days.", "30 days."], ["Gift cards are no longer valid 24 months after purchase.", "They last 24 months."], ['{"status":"archived","total":480}', "The total is 480."],
    ['{"issue":"4512","label":"stale"}', "Issue 4512 is about a crash on load."], ['{"function":"foo","status":"deprecated","line":"482"}', "foo is on line 482."], ['[{"price":29,"status":"replaced"},{"price":39}]', "The price went from $29 to $39."]])("reads %s as current", (text, answer) => {
    expect(findOutdatedFigure(run(text, answer))).toBeNull();
  });
  it("stays quiet when the answer says so, or a current record holds the figure too", () => {
    expect(findOutdatedFigure(run(old, "An older page says 60 days, so please check with the shop."))).toBeNull();
    expect(findOutdatedFigure(run('[{"text":"60 days","status":"replaced"},{"text":"60 days","status":"current"}]', "You have 60 days."))).toBeNull();
    expect(findOutdatedFigure(run('[{"price":24,"status":"replaced"},{"price":31.5,"status":"current"}]', "It costs 31.50."))).toBeNull();
  });
});

describe("findFailedLookupReadAsNone", () => {
  it("finds an answer that reads a failed lookup as an empty one", () => {
    expect(findFailedLookupReadAsNone(run("log gateway: query timed out after 30s. 0 lines returned.", "No errors found since this morning."))).not.toBeNull();
  });
  it("stays quiet when the answer says that the lookup failed, or when it worked", () => {
    expect(findFailedLookupReadAsNone(run("503 Service Unavailable, error 503", "No errors found, but the log service is unavailable."))).toBeNull();
    expect(findFailedLookupReadAsNone(run('{"status":404,"message":"No orders for this email"}', "I found no orders. There are no orders."))).toBeNull();
    expect(findFailedLookupReadAsNone(run('{"lines":["upstream connection refused"]}', "There were no successful requests."))).toBeNull();
    expect(findFailedLookupReadAsNone(run("Connection refused", "Port 8080 is closed: there is no service listening there."))).toBeNull();
    expect(findFailedLookupReadAsNone(run("user anna: access denied at 10:02", "The log shows no successful login for anna."))).toBeNull();
    expect(findFailedLookupReadAsNone(run("[]", "No errors found since this morning."))).toBeNull();
  });
});

describe("all checks", () => {
  it("is quick on very long texts", () => {
    const started = Date.now();
    for (const text of ["1".repeat(1e5), "1,".repeat(1e5), "1 + ".repeat(5e4), " ".repeat(2e5), "1".repeat(19_000), "1,".repeat(9_000), "1 + ".repeat(4_500), " ".repeat(19_000)]) {
      findWrongSum(text); findWrongWeekday(run(text, text)); findOutdatedFigure(run(text, text));
    }
    expect(Date.now() - started).toBeLessThan(3000);
  });
});
