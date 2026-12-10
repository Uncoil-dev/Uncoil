import { describe, expect, it } from "vitest";
import { PICK_AGENTS, startLabel, startPath } from "./closing-agents";

describe("closing agent picker", () => {
  it("offers four agents with unique ids", () => {
    expect(PICK_AGENTS.map((a) => a.id)).toEqual(["support", "research", "booking", "coding"]);
  });

  it("names the picked agent on the button and in the sign-up link", () => {
    const support = PICK_AGENTS[0];
    expect(startLabel(support)).toBe("Start free with your support agent");
    expect(startPath(support)).toBe("/sign-up?agent=support");
  });
});
