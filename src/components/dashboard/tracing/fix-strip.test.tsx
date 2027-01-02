// @vitest-environment node
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, test, vi } from "vitest";

vi.mock("convex/react", async (orig) => ({ ...(await orig<object>()), useMutation: () => async () => {}, useQuery: () => null }));

const { FixStrip, NextSteps } = await import("./fix-strip");
const { findTool, openInTool, TOOLS, toolLink } = await import("@/lib/open-in-tool");
const { lastTool, rememberTool } = await import("@/components/fix-button");
const claude = findTool("claude")!;
const failure = { title: [{ step: "s2", name: "issue_refund" }, " got no ", { code: "amount" }], line: ["It wasn't passed on."], others: 2, calm: false, text: "prompt" };
const html = (over: object = {}, onSend?: () => void) => renderToStaticMarkup(createElement(FixStrip, { failure: { ...failure, ...over }, onOpenStep: () => {}, onSend, waiting: "Waiting" }));

afterEach(() => vi.unstubAllGlobals());

test("the button copies the text first, opens the app either way, and says whether the copy worked", async () => {
  const did: string[] = [];
  const open = (href: string) => { did.push(href); };
  vi.stubGlobal("navigator", { clipboard: { writeText: async (text: string) => { did.push(`copied ${text}`); } } });
  expect(await openInTool(claude, "fix it", open)).toEqual({ copied: true, cut: false });
  expect(did).toEqual(["copied fix it", "claude://code/new?q=fix%20it"]);
  await openInTool(claude, "fix it", open, "fix it, with every step");
  expect(did.slice(2)).toEqual(["copied fix it, with every step", "claude://code/new?q=fix%20it"]);
  // A browser that asks for permission first must not hold up the app.
  vi.stubGlobal("navigator", { clipboard: { writeText: () => new Promise(() => {}) } });
  expect(await openInTool(claude, "again", open)).toEqual({ copied: false, cut: false });
  expect(did.at(-1)).toBe("claude://code/new?q=again");
});

test("a text too long for a tool's link asks to be pasted there, and every other link holds the whole text", () => {
  const long = "a & b\n".repeat(1500);
  for (const tool of TOOLS) {
    const { href, cut } = toolLink(tool, long);
    expect(cut).toBe(tool.id === "grok-build");
    if (cut) expect(href.length).toBeLessThan(10_000);
    else expect(decodeURIComponent(href.slice(tool.link.length))).toBe(long);
    expect(toolLink(tool, "short").cut).toBe(false);
  }
});

test("the button remembers the last tool, forgets it after a copy, and works without storage", () => {
  const stored = new Map<string, string>();
  vi.stubGlobal("window", { localStorage: { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => { stored.set(key, value); } } });
  expect(lastTool()).toBeUndefined();
  rememberTool(findTool("codex"));
  expect(lastTool()?.name).toBe("Codex");
  rememberTool();
  expect(lastTool()).toBeUndefined();
  const refuse = () => { throw new Error("blocked"); };
  vi.stubGlobal("window", { localStorage: { getItem: refuse, setItem: refuse } });
  rememberTool(claude);
  expect(lastTool()).toBeUndefined();
});

test("the strip links its step names, counts other failures, and offers to send the run only where that works", () => {
  expect(html()).toMatch(/<button [^>]*title="Show this step"[^>]*>issue_refund<\/button>/);
  expect(html()).toContain("2 more steps failed.");
  expect(html({ others: 1 })).toContain("1 more step failed.");
  expect(html()).not.toContain("Send it");
  expect(html({}, () => {})).toContain("Not your code? Send it");
});

test("yellow is for a run that failed; one that went on gets a quiet button, and no text means no button", () => {
  const button = (page: string) => page.split("<button ").find((part) => part.includes("Copy fix")) ?? "";
  expect(button(html())).toContain("bg-[#F4D44D]");
  expect(button(html({ calm: true }))).not.toContain("bg-[#F4D44D]");
  expect(html({ text: undefined })).not.toMatch(/Copy fix/);
});

test("the steps after the click name the folder, the question and what a repeat changes, only when the run shows them", () => {
  const steps = (over: object, to: Parameters<typeof NextSteps>[0]["to"] = { tool: claude, cut: false, copied: true }) => renderToStaticMarkup(createElement(NextSteps, { failure: { ...failure, ...over }, to })).split("<").map((part) => part.slice(part.indexOf(">") + 1)).join("");
  expect(steps({ file: "src/refund.ts", repository: "acme/shop" })).toContain("The one with src/refund.ts, where it failed.");
  expect(steps({ repository: "acme/shop" })).toContain("The one with acme/shop.");
  expect(steps({})).toContain("Code on GitHub? Pick the repository there.");
  expect(steps({ request: "Refund o1", changes: "issue_refund" })).toContain("Ask it the same: “Refund o1”. Use test data, issue_refund changes something real.");
  expect(steps({})).toMatch(/Ask it the same\.$/);
  expect(steps({ file: "src/refund.ts" }, null)).toContain("Open it in your agent&#x27;s folder first, the one with src/refund.ts.");
  expect(steps({}, { tool: findTool("grok-build")!, cut: true, copied: true })).toContain("so it is copied.");
  expect(steps({}, { tool: findTool("grok-build")!, cut: true, copied: false })).toContain("Copy it below first.");
});

test("nothing shows when no step needs fixing", () => {
  expect(renderToStaticMarkup(createElement(FixStrip, { failure: null, onOpenStep: () => {}, waiting: "" }))).toBe("");
});

test("a result replaces the strip only after a hand-off; before one it is a line under the cause", () => {
  const next = { runId: "r2", tone: "good" as const, title: [{ step: "s2", name: "issue_refund" }, " went through in the next run"], line: "Asked the same.", since: [{ step: "s2", name: "issue_refund" }, " went through."] };
  const strip = (over: object = {}) => renderToStaticMarkup(createElement(FixStrip, { failure, onOpenStep: () => {}, onOpenRun: () => {}, waiting: "", next, ...over }));
  expect(strip()).toContain("Copy fix");
  expect(strip()).toContain("Since then: ");
  expect(strip({ wasHanded: true })).not.toContain("Copy fix");
  expect(strip({ wasHanded: true })).toContain("Open that run");
  expect(strip({ wasHanded: true, next: { ...next, tone: "bad" } })).toContain("Open the new run");
  // Nothing new yet: the strip is as it was.
  expect(strip({ wasHanded: true, next: null })).toContain("Copy fix");
});
