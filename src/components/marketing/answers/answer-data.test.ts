import { describe, expect, it } from "vitest";
import { answers } from "@/lib/answers";
import { answerFormats, moreAnswers } from "./answer-data";
import { answerScreens } from "./answer-screens";

describe("answer page data", () => {
  it("lists what each answer page carries, ending with its points", () => {
    for (const a of answers) expect(answerFormats(a).at(-1), a.slug).toMatch(/point/);
  });

  it("links onward to other answers, wrapping at the end, never to itself", () => {
    for (const a of answers) {
      const more = moreAnswers(answers, a.slug);
      expect(more).toHaveLength(Math.min(3, answers.length - 1));
      expect(more.map((m) => m.slug)).not.toContain(a.slug);
    }
    const list = ["a", "b", "c", "d"].map((slug) => ({ ...answers[0], slug }));
    expect(moreAnswers(list, "d").map((m) => m.slug)).toEqual(["a", "b", "c"]);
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
});
