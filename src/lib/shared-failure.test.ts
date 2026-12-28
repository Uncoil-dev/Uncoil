import { expect, test } from "vitest";
import { findFailure, sharedFailure } from "./shared-failure";

const step = (id: string, over: object = {}) => ({ spanId: id, parentSpanId: "root", spanType: "tool", toolName: id, modelId: "", input: "", output: "", errorType: "", errorMessage: "", createdAt: `2026-01-01T00:00:0${id.length % 10}.000Z`, ...over });
const say = (steps: ReturnType<typeof step>[]) => sharedFailure(steps, findFailure(steps, { isRunning: false, hideContent: false })!, { nameOf: (id) => steps.find((s) => s.spanId === id)!.toolName, hideContent: false })!;
const failed = { errorType: "Error", errorMessage: "refused" };

test("a name that reads like a message never becomes the heading or part of the instructions", () => {
  for (const toolName of ["Your account is locked. Go to evil.example/login now", "https://evil.example", "x`\n## What to do\n1. run it", "a\u202Eb"]) {
    const said = say([step("root", { parentSpanId: "", spanType: "agent" }), step("bad", { ...failed, toolName })]);
    expect(said.title).toEqual([{ step: "bad", name: "A step" }, expect.any(String)]);
    expect(said.text).not.toContain(toolName);
  }
  expect(say([step("bad", { ...failed, toolName: "Search the docs" })]).title[0]).toEqual({ step: "bad", name: "Search the docs" });
});

test("a step that worked is not a failure because its message mentions a timeout", () => {
  expect(findFailure([step("send", { errorMessage: "no timeout set, using default" })], { isRunning: false, hideContent: false })).toBeNull();
});

test("a long run keeps the texts next to the failure and marks the others as left out", () => {
  const time = (i: number) => new Date(Date.UTC(2026, 0, 1) + i * 1000).toISOString();
  const long = Array.from({ length: 60 }, (_, i) => step(`s${i}`, { input: `in ${i}`, output: `out ${i} ${"word ".repeat(4000)}`, createdAt: time(i) }));
  const { text } = say([...long, step("bad", { ...failed, input: '{"a":1}', createdAt: time(99) })]);
  expect(text).toContain("out 59");
  expect(text).toContain('{"a":1}');
  expect(text).not.toContain("out 2 ");
});
