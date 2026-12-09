import { describe, expect, it } from "vitest";
import { playgroundReplayHref, replayFromStep, stashReplay, takeReplay } from "./replay";

const memory = () => {
  const data = new Map<string, string>();
  return { setItem: (k: string, v: string) => void data.set(k, v), getItem: (k: string) => data.get(k) ?? null, removeItem: (k: string) => void data.delete(k) };
};

describe("replay a step in the playground", () => {
  it("keeps every message in order and the model of a recorded call", () => {
    const input = JSON.stringify([{ role: "system", content: "Be brief." }, { role: "user", content: "Refund order 12?" }]);
    expect(replayFromStep({ input, modelId: "gpt-5.6-luna", name: "answer" })).toEqual({ text: "system: Be brief.\n\nuser: Refund order 12?", model: "gpt-5.6-luna", step: "answer" });
  });

  it("uses plain text input as is and drops a model name the playground would reject", () => {
    expect(replayFromStep({ input: "Say hi", modelId: "bad model!" })).toMatchObject({ text: "Say hi", model: undefined });
  });

  it("offers nothing when the step recorded no input", () => {
    expect(replayFromStep({ input: "  ", modelId: "gpt-5.6-luna" })).toBeNull();
  });

  it("hands the replay over once", () => {
    const storage = memory();
    stashReplay({ text: "hello", model: "claude-sonnet-5-5" }, storage);
    expect(takeReplay(storage)).toEqual({ text: "hello", model: "claude-sonnet-5-5", step: undefined });
    expect(takeReplay(storage)).toBeNull();
  });

  it("ignores a broken hand-over and links to the project's playground", () => {
    const storage = memory();
    storage.setItem("uncoil.playground.replay", "{nope");
    expect(takeReplay(storage)).toBeNull();
    expect(playgroundReplayHref("p 1")).toBe("/dashboard/p%201/playground?replay=1");
  });
});
