import { describe, expect, it } from "vitest";

import { answers } from "@/lib/answers";
import { answersByTopic, preview, topicBySlug } from "./topics";

describe("answers hub topics", () => {
  it("files every answer under exactly one topic and none under a missing one", () => {
    const filed = answersByTopic(answers).flatMap((t) => t.items.map((a) => a.slug));
    expect([...filed].sort()).toEqual(answers.map((a) => a.slug).sort());
    expect(Object.keys(topicBySlug).sort()).toEqual(answers.map((a) => a.slug).sort());
  });

  it("gives every topic at least one answer", () => {
    for (const t of answersByTopic(answers)) expect(t.items.length).toBeGreaterThan(0);
  });

  it("previews whole sentences and runs past a one-word opener", () => {
    expect(preview("Yes. Uncoil wraps your model client inside your own code, so calls go straight on. More.")).toBe("Yes. Uncoil wraps your model client inside your own code, so calls go straight on.");
    expect(preview("Uses v1.2 of the SDK for every call you make in your own code. Done.", 40)).toBe("Uses v1.2 of the SDK for every call you make in your own code.");
    expect(preview("No full stop")).toBe("No full stop");
  });
});
