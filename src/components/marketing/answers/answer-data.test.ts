import { describe, expect, it } from "vitest";
import { answers } from "@/lib/answers";
import { answerFormats, moreAnswers } from "./answer-data";
import { answerScreens } from "./answer-screens";
import { matches } from "./answer-index";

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

  it("gives each screen to a real answer, cut inside the picture, with its frame inside the cut", () => {
    const slugs = new Set(answers.map((a) => a.slug));
    for (const [slug, s] of Object.entries(answerScreens)) {
      expect(slugs.has(slug)).toBe(true);
      const { crop, mark } = s;
      expect(crop.x + crop.w).toBeLessThanOrEqual(s.w);
      expect(crop.y + crop.h).toBeLessThanOrEqual(s.h);
      if (mark) {
        expect(mark.x).toBeGreaterThanOrEqual(crop.x);
        expect(mark.y).toBeGreaterThanOrEqual(crop.y);
        expect(mark.x + mark.w).toBeLessThanOrEqual(crop.x + crop.w);
        expect(mark.y + mark.h).toBeLessThanOrEqual(crop.y + crop.h);
      }
    }
  });

  it("finds questions by every word typed, in any case", () => {
    const eu = { slug: "keep-ai-agent-traces-in-the-eu", question: "Can I keep my AI agent traces in the EU?", formats: "" };
    expect(matches(eu, "")).toBe(true);
    expect(matches(eu, "eu traces")).toBe(true);
    expect(matches(eu, "EU proxy")).toBe(false);
  });
});
