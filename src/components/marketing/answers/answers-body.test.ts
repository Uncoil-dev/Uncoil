import { describe, expect, it } from "vitest";
import { answers } from "@/lib/answers";
import { TOPICS, answersFor, firstSentence } from "./topics";

describe("answers hub topics", () => {
  it("places every registered answer under exactly one topic", () => {
    const placed = TOPICS.flatMap((t) => t.slugs);
    expect(new Set(placed).size).toBe(placed.length);
    expect([...placed].sort()).toEqual(answers.map((a) => a.slug).sort());
  });

  it("returns the answers of a topic in the topic's order", () => {
    for (const t of TOPICS) expect(answersFor(t).map((a) => a.slug)).toEqual(t.slugs);
  });

  it("takes the first sentence of an answer", () => {
    expect(firstSentence({ ...answers[0], answer: "One. Two." })).toBe("One.");
    expect(firstSentence({ ...answers[0], answer: "Only one" })).toBe("Only one");
  });
});
