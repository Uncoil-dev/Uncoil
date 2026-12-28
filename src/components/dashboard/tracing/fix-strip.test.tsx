// @vitest-environment node
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, test, vi } from "vitest";

vi.mock("convex/react", async (orig) => ({ ...(await orig<object>()), useMutation: () => async () => {}, useQuery: () => null }));

const { FixStrip, NextSteps } = await import("./fix-strip");
const { openInClaude } = await import("@/lib/open-in-claude");
const failure = { title: [{ step: "s2", name: "issue_refund" }, " got no ", { code: "amount" }], line: ["It wasn't passed on."], others: 2, calm: false, text: "prompt" };
const html = (over: object = {}, onSend?: () => void) => renderToStaticMarkup(createElement(FixStrip, { failure: { ...failure, ...over }, onOpenStep: () => {}, onSend, waiting: "Waiting" }));

afterEach(() => vi.unstubAllGlobals());

test("the button copies the text first, opens the app either way, and says whether the copy worked", async () => {
  const did: string[] = [];
  const open = (href: string) => { did.push(href); };
  vi.stubGlobal("navigator", { clipboard: { writeText: async (text: string) => { did.push(`copied ${text}`); } } });
  expect(await openInClaude("fix it", open)).toBe(true);
  expect(did).toEqual(["copied fix it", "claude://code/new?q=fix%20it"]);
  // A browser that asks for permission first must not hold up the app.
  vi.stubGlobal("navigator", { clipboard: { writeText: () => new Promise(() => {}) } });
  expect(await openInClaude("again", open)).toBe(false);
  expect(did.at(-1)).toBe("claude://code/new?q=again");
});

test("the strip links its step names, counts other failures, and offers to send the run only where that works", () => {
  expect(html()).toMatch(/<button [^>]*title="Show this step"[^>]*>issue_refund<\/button>/);
  expect(html()).toContain("2 more steps failed.");
  expect(html({ others: 1 })).toContain("1 more step failed.");
  expect(html()).not.toContain("Send it");
  expect(html({}, () => {})).toContain("Not your code? Send it");
});

test("yellow is for a run that failed; one that went on gets a quiet button, and no text means no button", () => {
  const button = (page: string) => page.split("<button ").find((part) => part.includes("Fix with Claude")) ?? "";
  expect(button(html())).toContain("bg-[#F4D44D]");
  expect(button(html({ calm: true }))).not.toContain("bg-[#F4D44D]");
  expect(html({ text: undefined })).not.toMatch(/Fix with Claude|Copy the text/);
});

test("the steps after the click name the folder, the question and what a repeat changes, only when the run shows them", () => {
  const steps = (over: object, to: "claude" | "clipboard" = "claude") => renderToStaticMarkup(createElement(NextSteps, { failure: { ...failure, ...over }, to })).split("<").map((part) => part.slice(part.indexOf(">") + 1)).join("");
  expect(steps({ file: "src/refund.ts", repository: "acme/shop" })).toContain("The one with src/refund.ts, where it failed.");
  expect(steps({ repository: "acme/shop" })).toContain("The one with acme/shop.");
  expect(steps({})).toContain("Code on GitHub? Pick the repository there.");
  expect(steps({ request: "Refund o1", changes: "issue_refund" })).toContain("Ask it the same: “Refund o1”. Use test data, issue_refund changes something real.");
  expect(steps({})).toMatch(/Ask it the same\.$/);
  expect(steps({ file: "src/refund.ts" }, "clipboard")).toContain("Open it in your agent&#x27;s folder first, the one with src/refund.ts.");
});

test("nothing shows when no step needs fixing", () => {
  expect(renderToStaticMarkup(createElement(FixStrip, { failure: null, onOpenStep: () => {}, waiting: "" }))).toBe("");
});

test("a result replaces the strip only after a hand-off; before one it is a line under the cause", () => {
  const next = { runId: "r2", tone: "good" as const, title: [{ step: "s2", name: "issue_refund" }, " went through in the next run"], line: "Asked the same.", since: [{ step: "s2", name: "issue_refund" }, " went through."] };
  const strip = (over: object = {}) => renderToStaticMarkup(createElement(FixStrip, { failure, onOpenStep: () => {}, onOpenRun: () => {}, waiting: "", next, ...over }));
  expect(strip()).toMatch(/Fix with Claude/);
  expect(strip()).toContain("Since then: ");
  expect(strip({ wasHanded: true })).not.toContain("Fix with Claude");
  expect(strip({ wasHanded: true })).toContain("Open that run");
  expect(strip({ wasHanded: true, next: { ...next, tone: "bad" } })).toContain("Open the new run");
  // Nothing new yet: the strip is as it was.
  expect(strip({ wasHanded: true, next: null })).toContain("Fix with Claude");
});
