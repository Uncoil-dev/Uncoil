// @vitest-environment node
import { afterEach, describe, expect, it } from "vitest";
import { ASK_EVENT, askAssistant } from "./assistant-ask";

describe("askAssistant", () => {
  afterEach(() => { delete (globalThis as { window?: unknown }).window; });

  it("sends the question to whatever Assistant panel listens on the page", () => {
    const page = new EventTarget();
    (globalThis as { window?: unknown }).window = page;
    const heard: unknown[] = [];
    page.addEventListener(ASK_EVENT, (event) => heard.push((event as CustomEvent).detail));
    askAssistant("Why did this run fail?");
    askAssistant();
    expect(heard).toEqual([{ question: "Why did this run fail?" }, { question: undefined }]);
  });
});
