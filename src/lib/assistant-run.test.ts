import { describe, expect, it } from "vitest";
import { buildDigest, type AskSpan } from "./ask-ai";
import { buildRunChatPrompt, fitDigest, MAX_RUN_PROMPT_CHARS, RUN_CHAT_SYSTEM_PROMPT } from "./assistant-run";

const text = "word ".repeat(200);
const run = (length: number, failedAt?: number): AskSpan[] => Array.from({ length }, (_, index) => ({
  spanId: `s${index}`, spanType: "tool", toolName: `step_${index}`, createdAt: new Date(Date.UTC(2026, 11, 22, 10, 0, index)).toISOString(),
  latencyMs: index === 30 ? 9000 : 10, input: `in-${index} ${text}`, output: `out-${index} ${text}`, ...(index === failedAt ? { errorType: "ApiError", errorMessage: "no order" } : {}),
}));

describe("a long run in a chat", () => {
  it("leaves a short digest alone", () => {
    const digest = buildDigest(run(3));
    expect(fitDigest(digest, 24_000)).toBe(digest);
  });

  it("keeps the failure and the steps before it whole, and names every other step", () => {
    const digest = fitDigest(buildDigest(run(60, 50)), 18_000);
    expect(digest.length).toBeLessThanOrEqual(18_000);
    for (const index of [45, 46, 47, 48, 49, 50]) expect(digest).toContain(`output: out-${index} `);
    for (let index = 0; index < 60; index += 1) expect(digest).toContain(`"step_${index}"`);
    expect(digest).toMatch(/"step_10"[^\n]*\n {3}input and output left out/);
  });

  it("still shows the time of every step, so the slowest can be found", () => {
    expect(fitDigest(buildDigest(run(60)), 18_000)).toMatch(/"step_30" \| time=9\.00 s/);
  });

  it("stays under the cap with a long conversation, and keeps the last question", () => {
    const turns = Array.from({ length: 12 }, (_, index) => ({ role: "user" as const, text: `q${index} ${"x".repeat(1190)}` }));
    const prompt = buildRunChatPrompt(run(60, 50), turns);
    expect(prompt.length).toBeLessThanOrEqual(MAX_RUN_PROMPT_CHARS);
    expect(prompt).toContain("Person: q11 ");
  });

  it("names the button that leads out of the chat", () => {
    expect(RUN_CHAT_SYSTEM_PROMPT).toContain('press "General chat"');
  });
});
