// @vitest-environment node
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";

vi.mock("convex/react", async (orig) => ({ ...(await orig<object>()), useMutation: () => async () => {}, useQuery: () => null }));

const { FixBox } = await import("./fix-box");
const step = { toolName: "check_and_charge", errorType: "tool_error", errorMessage: "Connection reset" };

test("an uncertain payment step with a later success stays unresolved and shows the later success separately", () => {
  const html = renderToStaticMarkup(createElement(FixBox, { step, recovered: false, laterSuccess: true }));
  expect(html).not.toContain("Recovered.");
  expect(html).toContain("A later identical call succeeded");
  expect(html).toContain("check the original request status first");
  expect(html).not.toMatch(/retry check_and_charge|submit the payment again/i);
});

test("the box hands the failure over with two buttons, both 40px tall on phones", () => {
  const html = renderToStaticMarkup(createElement(FixBox, { step, recovered: false, fixText: "prompt" }));
  for (const name of ["Fix with Claude", "Copy the text"]) {
    const element = html.split(/<(?=a |button )/).find((item) => item.includes(`>${name}<`)) ?? "";
    expect(element, name).toContain("max-sm:min-h-10");
  }
  expect(html).not.toContain("The text is copied");
});

test("the button copies the text first, opens the app either way, and says whether the copy worked", async () => {
  const { openInClaude } = await import("./fix-with-claude");
  const did: string[] = [];
  const open = (href: string) => { did.push(href); };
  vi.stubGlobal("navigator", { clipboard: { writeText: async (text: string) => { did.push(`copied ${text}`); } } });
  expect(await openInClaude("fix it", open)).toBe(true);
  expect(did).toEqual(["copied fix it", "claude://code/new?q=fix%20it"]);
  // A browser that asks for permission first must not hold up the app.
  vi.stubGlobal("navigator", { clipboard: { writeText: () => new Promise(() => {}) } });
  expect(await openInClaude("again", open)).toBe(false);
  expect(did.at(-1)).toBe("claude://code/new?q=again");
  vi.unstubAllGlobals();
});

test("a step with no later success shows no later-success note", () => {
  expect(renderToStaticMarkup(createElement(FixBox, { step, recovered: false }))).not.toContain("A later identical call");
});
test("a failed write shows a provider-side verification step", () => {
  const html = renderToStaticMarkup(createElement(FixBox, { step, recovered: false }));
  expect(html).toContain("How to verify");
  expect(html).toContain("provider log");
  expect(html).toContain("at most once");
});
test("a read tool timeout shows the short read advice with the side effect check", () => {
  const html = renderToStaticMarkup(createElement(FixBox, { step: { toolName: "get_customer", timedOut: true, errorMessage: "" }, recovered: false }));
  expect(html).toContain("If get_customer only reads data");
  expect(html).toContain("check the original request status first and confirm idempotency");
  expect(html).not.toMatch(/stop for review|idempotency key/);
});

const { buildFixPrompt } = await import("@/lib/fix-prompt");
const { suggestStepFix } = await import("@/lib/error-group-fix");
const spanOf = (over: Record<string, string>) => ({
  spanId: "s1", spanType: "tool_call", input: "", output: "", modelId: "", toolName: "", parentSpanId: "",
  errorType: "Error", errorMessage: "402 insufficient credits", createdAt: "2026-01-01T00:00:00.000Z", ...over,
});

test("the displayed fix and the copied prompt give the same cause, recommendation and verification", () => {
  const cases = [
    spanOf({ toolName: "gpt4_invoice", modelId: "gpt-4o-mini" }),
    spanOf({ toolName: "charge_card", modelId: "gpt-4o-mini" }),
    spanOf({ toolName: "gemini-2-invoice" }),
    spanOf({ toolName: "gpt-4o-mini", spanType: "llm_call", modelId: "gpt-4o-mini" }),
    spanOf({ toolName: "gpt4_invoice" }),
  ];
  for (const span of cases) {
    const html = renderToStaticMarkup(createElement(FixBox, { step: span, recovered: false })).replaceAll("&#x27;", "'");
    const prompt = buildFixPrompt([span])!;
    const fix = suggestStepFix(span)!;
    expect(prompt, span.toolName).toContain(`${fix.cause} ${fix.fix}`);
    expect(html, span.toolName).toContain(fix.cause);
    expect(html, span.toolName).toContain(fix.fix);
    expect(prompt, span.toolName).toContain(fix.check!);
    expect(html, span.toolName).toContain(fix.check!);
    const model = span.spanType === "llm_call";
    expect(html.includes("model provider"), span.toolName).toBe(model);
    expect(prompt.includes("model provider"), span.toolName).toBe(model);
  }
});

test("a DEADLINE_EXCEEDED error gets the same timeout cause in the box and the prompt", () => {
  const span = spanOf({ toolName: "charge_card", errorType: "Error", errorMessage: "DEADLINE_EXCEEDED", timedOut: false as never });
  const html = renderToStaticMarkup(createElement(FixBox, { step: span, recovered: false })).replaceAll("&#x27;", "'");
  const prompt = buildFixPrompt([span])!;
  const fix = suggestStepFix(span)!;
  expect(fix.cause).toContain("took longer than its time limit");
  expect(html).toContain(fix.cause);
  expect(prompt).toContain("What the run shows: ");
  expect(prompt).toContain(`${fix.cause} ${fix.fix}`);
});

const { LikelyCauseView } = await import("./likely-cause");
const causeHtml = (answer: Parameters<typeof LikelyCauseView>[0]["answer"]) =>
  renderToStaticMarkup(createElement(FixBox, { step: { toolName: "issue_refund", errorType: "ValueError", errorMessage: "too much" }, recovered: false, likelyCause: createElement(LikelyCauseView, { answer, onAsk: () => {}, onOpenStep: () => {} }) }));

test("the fix box shows the likely cause with the step it comes from, worded as likely", () => {
  const html = causeHtml({ stepId: "s", stepName: "lookup_order", quote: "total 4200", cause: "The total is in cents." });
  expect(html).toContain("Likely cause, from an earlier step");
  expect(html).toContain("lookup_order: total 4200");
  expect(html).toContain("Open that step");
  expect(html).not.toContain("No known cause");
});

test("the fix box says when the evidence is not enough, and offers a button when it has not looked yet", () => {
  expect(causeHtml({ stepId: null })).toContain("Not enough evidence in the earlier steps to name a cause.");
  expect(causeHtml({ ask: true })).toContain("Find the likely cause");
  expect(causeHtml({ off: true })).not.toContain("likely cause");
  expect(causeHtml({ error: "No checks left." })).toContain("Try again");
});
