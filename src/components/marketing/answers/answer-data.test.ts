import { describe, expect, it } from "vitest";
import { answers } from "@/lib/answers";
import { answerFormats, moreAnswers } from "./answer-data";

describe("answer page data", () => {
  it("lists what each answer page carries, ending with its points", () => {
    const multi = answers.find((a) => a.slug === "trace-a-multi-agent-system")!;
    const formats = answerFormats(multi);
    expect(formats[0]).toMatch(/steps$/);
    expect(formats).toContain("code");
    expect(formats.at(-1)).toMatch(/point/);
  });

  it("links onward to other answers, wrapping at the end, never to itself", () => {
    for (const a of answers) {
      const more = moreAnswers(answers, a.slug);
      expect(more).toHaveLength(Math.min(3, answers.length - 1));
      expect(more.map((m) => m.slug)).not.toContain(a.slug);
    }
    const last = answers.at(-1)!;
    expect(moreAnswers(answers, last.slug)[0]).toBe(answers[0]);
  });
});
