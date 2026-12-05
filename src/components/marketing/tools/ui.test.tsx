import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CopyButton } from "./ui";

describe("CopyButton", () => {
  it("keeps its label in a polite live region so copy results are announced", () => {
    const html = renderToStaticMarkup(createElement(CopyButton, { text: "x", label: "Copy JSON" }));
    expect(html).toMatch(/<span aria-live="polite">Copy JSON<\/span>/);
  });
});

describe("text tool widgets", () => {
  it.each([
    ["TokenCounter", "./token-counter", "TokenCounter"],
    ["PromptChecker", "./prompt-checker", "PromptChecker"],
    ["ContextChecker", "./context-checker", "ContextChecker"],
    ["JsonFixer", "./json-fixer", "JsonFixer"],
  ])("%s renders inside the dark bench without white surfaces", async (_n, path, name) => {
    const mod = await import(/* @vite-ignore */ path);
    const html = renderToStaticMarkup(createElement(mod[name]));
    expect(html).toContain("bg-[#090909]");
    expect(html).not.toContain("bg-white");
  });
});
