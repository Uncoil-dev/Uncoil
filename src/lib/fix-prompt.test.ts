import { describe, expect, it } from "vitest";
import { buildFixPrompt, fixAgentLinks, fixPromptText, fixPromptForRun, FIX_PROMPT_MAX_CHARS, type FixPromptSpan } from "./fix-prompt";

const FAKE_KEY = ["sk", "live", "abcdef123456"].join("_");

const span = (over: Partial<FixPromptSpan>): FixPromptSpan => ({
  spanId: "s", spanType: "llm_call", input: "", output: "", modelId: "", toolName: "", parentSpanId: "root",
  errorType: "", errorMessage: "", createdAt: "2026-01-01T00:00:00.000Z", ...over,
});

const run = [
  span({ spanId: "root", parentSpanId: "", spanType: "agent", input: "Summarise the refund policy for jane@example.com", createdAt: "2026-01-01T00:00:00.000Z" }),
  span({ spanId: "llm", modelId: "gpt-5-mini", input: "plan", createdAt: "2026-01-01T00:00:01.000Z" }),
  span({ spanId: "late", spanType: "tool_call", toolName: "send_email", errorType: "Timeout", errorMessage: "later failure", createdAt: "2026-01-01T00:00:03.000Z" }),
  span({ spanId: "tool", spanType: "tool_call", toolName: "search_docs", input: `{"query":"refunds","apiKey":"${FAKE_KEY}"}`,
    errorType: "HTTPError", errorMessage: "404 Not Found for /v1/docs/refunds", createdAt: "2026-01-01T00:00:02.000Z" }),
];

describe("buildFixPrompt", () => {
  it("opens with a plain-language What broke line", () => {
    expect(buildFixPrompt(run)!).toContain('What broke: Step 3 (`search_docs`) failed with "404 Not Found for /v1/docs/refunds"');
  });

  it("names the first failing step, its error and input, with models and tools", () => {
    const prompt = buildFixPrompt(run)!;
    expect(prompt).toContain("## First failing step\nsearch_docs (tool_call)");
    expect(prompt).toContain("HTTPError: 404 Not Found for /v1/docs/refunds");
    expect(prompt).toContain('"query":"refunds"');
    expect(prompt).toContain("## Models used\ngpt-5-mini");
    expect(prompt).toContain("## Tools used\nsearch_docs, send_email");
    expect(prompt).not.toContain("later failure");
  });

  it("keeps secrets and personal data redacted", () => {
    const prompt = buildFixPrompt(run)!;
    expect(prompt).not.toContain(FAKE_KEY);
    expect(prompt).not.toContain("jane@example.com");
    expect(prompt).toContain("[REDACTED_API_KEY]");
    expect(prompt).toContain("Summarise the refund policy for [REDACTED_EMAIL]");
  });

  it("stays under the paste size limit with huge payloads", () => {
    const huge = "x".repeat(50_000);
    const prompt = buildFixPrompt([span({ parentSpanId: "", input: huge, errorType: "Boom", errorMessage: huge, stackTrace: huge })])!;
    expect(prompt.length).toBeLessThanOrEqual(FIX_PROMPT_MAX_CHARS + 60);
    expect(prompt).toContain("## Error\nBoom: x");
    expect(prompt).toContain("[cut, 48806 more characters]");
  });

  it("returns null when nothing failed", () => {
    expect(buildFixPrompt(run.filter((s) => !s.errorType))).toBeNull();
  });
});

describe("fixPromptForRun", () => {
  it("offers a prompt only for failed runs that have a failing step", () => {
    expect(fixPromptForRun("failed", run)).toBe(buildFixPrompt(run));
    expect(fixPromptForRun("completed", run)).toBeNull();
    expect(fixPromptForRun("running", run)).toBeNull();
    expect(fixPromptForRun("failed", run.filter((s) => !s.errorType))).toBeNull();
    expect(fixPromptForRun("failed", [])).toBeNull();
  });
});

describe("fixAgentLinks", () => {
  const target = { runId: "run_42", url: "https://eu.uncoil.dev/dashboard/p1/tracing?trace=run_42" };
  const decode = (href: string) => decodeURIComponent(href.slice(href.indexOf("=") + 1));

  it("opens Claude Code and Cursor with the redacted fix prompt and the run link", () => {
    const links = fixAgentLinks(buildFixPrompt(run)!, target);
    expect(links.map((link) => link.id)).toEqual(["claude-code", "cursor"]);
    expect(links[0].href.startsWith("claude-cli://open?q=")).toBe(true);
    expect(links[1].href.startsWith("https://cursor.com/link/prompt?text=")).toBe(true);
    for (const link of links) {
      const text = decode(link.href);
      expect(text).toContain("HTTPError: 404 Not Found for /v1/docs/refunds");
      expect(text).toContain(target.url);
      expect(text).toContain("call get_run with this id");
      expect(text).not.toContain(FAKE_KEY);
    }
  });

  it("opens Claude Code in the agent's repository when the run names one", () => {
    const [claude] = fixAgentLinks("Fix it.", { ...target, repo: "acme/support-bot" });
    expect(claude.href).toMatch(/^claude-cli:\/\/open\?repo=acme%2Fsupport-bot&q=/);
    expect(decodeURIComponent(claude.href.split("&q=")[1])).not.toContain("home folder");
  });

  it("tells the agent to move to the right folder when the repository is unknown", () => {
    for (const repo of [undefined, "support-bot", "../x/y"]) {
      const [claude] = fixAgentLinks("Fix it.", { ...target, repo });
      expect(claude.href.startsWith("claude-cli://open?q=")).toBe(true);
      expect(decode(claude.href)).toMatch(/^This session may have opened in your home folder/);
    }
  });

  it("cuts a long prompt to fit each app but keeps the run link at the end", () => {
    const long = "x".repeat(FIX_PROMPT_MAX_CHARS);
    const [claude, cursor] = fixAgentLinks(long, target);
    expect(decode(claude.href).length).toBeLessThanOrEqual(5000);
    expect(decode(claude.href).endsWith("read every step.")).toBe(true);
    expect(cursor.href.length).toBeLessThanOrEqual(10_000);
    expect(decode(cursor.href)).toContain(target.url);
  });
});

describe("fixPromptText", () => {
  it("ends the pasted prompt with the run address and id", () => {
    const text = fixPromptText("Fix the timeout.", { runId: "run_1", url: "https://example.test/run_1" });
    expect(text.startsWith("Fix the timeout.")).toBe(true);
    expect(text.endsWith("https://example.test/run_1\nRun id: run_1")).toBe(true);
  });
});

it("explains the failing child when its error reached the parent", () => {
  const prompt = buildFixPrompt([{ ...run[0], spanType: "error", errorType: "HTTPError" }, ...run.slice(1)]);
  expect(prompt).toContain('What broke: Step 3 (`search_docs`) failed');
  expect(prompt).toContain("404 Not Found for /v1/docs/refunds");
});
