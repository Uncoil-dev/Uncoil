import { describe, expect, test } from "vitest";
import { findUnhappySignals, type UnhappySignal } from "./unhappy-user";

function signalsOf(message: string): UnhappySignal[] {
  return findUnhappySignals(["hello there, first message", message]).turns[0]?.signals ?? [];
}

describe("findUnhappySignals", () => {
  test("flags a message saying the answer was wrong", () => {
    expect(signalsOf("That's wrong, I asked for the March report")).toContain("wrong");
    expect(signalsOf("this still doesn't work")).toContain("wrong");
    expect(signalsOf("not what I asked")).toContain("wrong");
  });

  test("flags a request for a person", () => {
    expect(signalsOf("Can I talk to a human please")).toContain("human");
    expect(signalsOf("get me a real person")).toContain("human");
  });

  test("flags angry wording, punctuation runs and all-caps messages", () => {
    expect(signalsOf("this is useless")).toContain("frustration");
    expect(signalsOf("why is this happening??")).toContain("frustration");
    expect(signalsOf("FIX THIS RIGHT NOW")).toContain("frustration");
  });

  test("flags exact repeats and close rephrasings of the previous ask", () => {
    const result = findUnhappySignals([
      "How do I reset my password for the dashboard",
      "how do i reset my password for the dashboard?",
      "How can I reset my password for the dashboard",
    ]);
    expect(result.turns).toEqual([
      { index: 1, signals: ["repeat"] },
      { index: 2, signals: ["rephrase"] },
    ]);
  });

  test("does not flag ordinary messages", () => {
    for (const text of ["No problem, thanks", "that works", "doesn't matter", "Is it wrong to cache this?", "OK THANKS", ""]) {
      expect(signalsOf(text)).toEqual([]);
    }
  });

  test("labels frustration and a stuck streak of three or more", () => {
    const stuck = findUnhappySignals([
      "export my data to csv please now",
      "export my data to csv please now",
      "export my data to csv please now",
      "export my data to csv please now",
    ]);
    expect(stuck.stuck).toBe(4);
    expect(stuck.labels).toEqual(["Stuck x4"]);

    const upset = findUnhappySignals(["hello", "this is useless"]);
    expect(upset.labels).toEqual(["Possible frustration"]);
    expect(upset.stuck).toBe(0);

    expect(findUnhappySignals(["same question here again", "same question here again"]).labels).toEqual([]);
  });

  test("does not treat code operators as frustration", () => {
    expect(signalsOf("let x = !!value")).toEqual([]);
    expect(signalsOf("use a ?? b for the default")).toEqual([]);
    expect(signalsOf("const ok = !!user && !!token;")).toEqual([]);
  });

  test("only flags a person request phrased as a first-person ask", () => {
    for (const text of [
      "can you chat with the agent",
      "write reply for customer support ticket",
      "representative sample size",
    ]) {
      expect(signalsOf(text)).toEqual([]);
    }
    expect(signalsOf("I want to speak with a real person")).toContain("human");
    expect(signalsOf("let me talk to the manager")).toContain("human");
    expect(signalsOf("please give me a live agent")).toContain("human");
  });

  test("ignores complaints in the first message and bare 'incorrect'", () => {
    expect(findUnhappySignals(["My code doesn't work, can you help?"]).turns).toEqual([]);
    expect(findUnhappySignals(["", "this is useless"]).turns).toEqual([]);
    expect(signalsOf("the incorrect value is stored in column b")).toEqual([]);
  });

  test("normalises curly apostrophes", () => {
    expect(signalsOf("that\u2019s wrong")).toContain("wrong");
  });

  test("ignores short messages for repeats", () => {
    expect(findUnhappySignals(["yes", "yes", "yes"]).stuck).toBe(0);
    const loop = findUnhappySignals(["ok", "continue", "ok", "continue", "ok"]);
    expect(loop.stuck).toBe(0);
    expect(loop.turns).toEqual([]);
  });

  test("does not treat identifiers or logs in capitals as shouting", () => {
    expect(signalsOf("ECONNREFUSED 127.0.0.1 CONNECTION REFUSED")).toEqual([]);
    expect(signalsOf("MAX_RETRY_COUNT SET TO FIVE")).toEqual([]);
    expect(signalsOf("FIX THIS RIGHT NOW")).toContain("frustration");
  });
});
