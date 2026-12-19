import { describe, expect, it } from "vitest";
import { editorRunUrl } from "@/components/dashboard/tracing/format";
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
    expect(buildFixPrompt(run)!).toContain("What broke: 2 steps failed: search_docs (404 Not Found for /v1/docs/refunds), send_email (later failure).");
  });

  it("names the first failing step, its error and input, with models and tools", () => {
    const prompt = buildFixPrompt(run)!;
    expect(prompt).toContain("Check later steps for recovery");
    expect(prompt).toContain("Never replay writes");
    expect(prompt).toContain("## First failing step\nsearch_docs (tool_call)");
    expect(prompt).toContain("HTTPError: 404 Not Found for /v1/docs/refunds");
    expect(prompt).toContain('"query":"refunds"');
    expect(prompt).toContain("## Models used\ngpt-5-mini");
    expect(prompt).toContain("## Tools used\nsearch_docs, send_email");
    expect(prompt.split("## Error")[1]).not.toContain("later failure");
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

describe("editor handoff address", () => {
  it("carries only the trace path, trace and step in the copied text and both decoded editor links", () => {
    const url = editorRunUrl("https://app.example/dashboard/p1/tracing?search=api_key%3Dsk-live-123&range=7d#token=abc", "run_1", "tool");
    const prompt = buildFixPrompt(run, "tool")!;
    const texts = [fixPromptText(prompt, { runId: "run_1", url }), ...fixAgentLinks(prompt, { runId: "run_1", url }).map((link) => decodeURIComponent(link.href))];
    expect(texts).toHaveLength(3);
    for (const text of texts) {
      expect(text).toContain("https://app.example/dashboard/p1/tracing?trace=run_1&step=tool");
      expect(text).not.toMatch(/sk-live|api_key|range=7d|token=abc/);
    }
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
  expect(prompt).toContain("What broke: 2 steps failed: search_docs (404 Not Found for /v1/docs/refunds)");
  expect(prompt).toContain("404 Not Found for /v1/docs/refunds");
});

it("omits recovered requests and selects the remaining failure", () => {
  const first = span({ spanId: "a", spanType: "tool_call", toolName: "search", input: "query", errorType: "Unavailable" });
  const retry = span({ spanId: "b", spanType: "tool_call", toolName: "search", input: "query", createdAt: "2026-01-01T00:00:01.000Z" });
  const other = span({ spanId: "c", spanType: "tool_call", toolName: "refund", input: "order", errorType: "Denied", createdAt: "2026-01-01T00:00:02.000Z" });
  expect(buildFixPrompt([first, retry])).toBeNull();
  expect(buildFixPrompt([first, retry, other])).toContain("## First failing step\nrefund");
});

it("redacts recorded tool and model names in the prompt", () => {
  const prompt = buildFixPrompt([span({ spanId: "bad", spanType: "tool_call", toolName: "contact jane@example.com", modelId: "jane@example.com", errorType: "Timeout" })])!;
  expect(prompt).not.toContain("jane@example.com");
});

describe("credential redaction", () => {
  const github = ["ghp", "A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8"].join("_");
  const patToken = ["github", "pat", "A1b2C3d4E5f6G7h8I9j0K1l2M3"].join("_");
  const aws = ["AKIA", "ABCDEFGH12345678"].join("");
  const jwt = ["eyJhbGciOiJIUzI1NiJ9", "eyJzdWIiOiJzeW50aGV0aWMifQ", "c2lnbmF0dXJlMTIz"].join(".");
  const bearer = "Bearer abc123.def456-ghi789";
  const secrets = [github, patToken, aws, jwt, "abc123.def456-ghi789"];
  const failing = (over: Partial<FixPromptSpan>) => buildFixPrompt([span({ parentSpanId: "", spanType: "tool_call", errorType: "Boom", ...over })])!;

  it("redacts bearer headers, GitHub tokens, AWS key ids and JWTs in every field", () => {
    const all = `Authorization: ${bearer} ${github} ${patToken} ${aws} ${jwt}`;
    const prompt = failing({ input: all, errorMessage: all, stackTrace: all, toolName: all, modelId: all });
    for (const secret of secrets) expect(prompt).not.toContain(secret);
    expect(prompt).toContain("Bearer [REDACTED_TOKEN]");
    expect(prompt).toContain("[REDACTED_GITHUB_TOKEN]");
    expect(prompt).toContain("[REDACTED_AWS_KEY_ID]");
    expect(prompt).toContain("[REDACTED_JWT]");
  });

  it("redacts a token that straddles the clip boundary of a long value", () => {
    for (const offset of [1150, 1190, 1195, 1300]) {
      const input = `${"y ".repeat(offset / 2)}${github} ${jwt} ${aws} ${"z".repeat(3000)}`;
      const prompt = failing({ input });
      for (const secret of [github, jwt, aws, github.slice(0, 12), aws.slice(0, 10)]) expect(prompt).not.toContain(secret);
    }
  });

  it("keeps safe identifiers readable", () => {
    const safe = "Bearer authentication failed for ghost_run_identifier, AKIA prefix, span_ghp_1, eyJ alone, key AKIAshort";
    expect(failing({ errorMessage: safe })).toContain(safe);
  });
});

it("builds the prompt for the selected actionable step only", () => {
  const late = buildFixPrompt(run, "late")!;
  expect(late).toContain("## Selected failing step\nsend_email");
  expect(late).toContain("An earlier step also failed");
  expect(late).not.toContain("First failing step");
  expect(buildFixPrompt(run, "root")).toBeNull();
});

it("keeps uncertain writes actionable and hides alphabetic and short bearer credentials", () => {
  const call = span({ spanId: "write", spanType: "tool_call", toolName: "refund", input: "order", errorType: "DeadlineExceeded", errorMessage: "Authorization: Bearer syntheticletters" });
  const later = { ...call, spanId: "later", errorType: "", errorMessage: "", createdAt: "2026-01-01T00:00:03.000Z" };
  expect(buildFixPrompt([call, later])).toContain("verify the original request status");
  for (const token of ["syntheticletters", "abcde"]) {
    expect(buildFixPrompt([{ ...call, errorMessage: "Authorization: Bearer " + token }])).not.toContain(token);
  }
});

describe("How to check the fix", () => {
  const checkOf = (prompt: string) => prompt.split("## How to check the fix\n")[1]?.split("\n\n")[0] ?? "";

  it("replays a plain tool error with the step named, then points at Check fix", () => {
    const check = checkOf(buildFixPrompt(run)!);
    expect(check).toContain("confirm search_docs no longer fails");
    expect(check).toContain("Check fix");
    expect(check).not.toContain("did not go through");
  });

  it("starts with a status check when a write timed out", () => {
    const prompt = buildFixPrompt([span({ spanId: "r", parentSpanId: "", spanType: "agent" }), span({ spanId: "w", spanType: "tool_call", toolName: "issue_refund", errorType: "Timeout", errorMessage: "timed out after 30s" })])!;
    expect(checkOf(prompt).split("\n")[0]).toContain("confirm the original issue_refund call did not go through");
  });

  it("checks the key itself for an auth error, not a mocked replay", () => {
    const prompt = buildFixPrompt([span({ spanId: "r", parentSpanId: "", spanType: "agent" }), span({ spanId: "m", modelId: "gpt-5-mini", errorType: "AuthError", errorMessage: "401 Unauthorized" })])!;
    expect(checkOf(prompt)).toContain("returns a 200");
    expect(checkOf(prompt)).not.toContain("mocked");
  });

  it("is absent when no step failed", () => {
    expect(buildFixPrompt([span({ spanId: "ok", parentSpanId: "" })])).toBeNull();
  });
});

describe("Likely cause and fix", () => {
  const likelyOf = (prompt: string) => prompt.split("## Likely cause and fix\n")[1]?.split("\n\n")[0] ?? "";
  const failing = (over: Partial<FixPromptSpan>) => buildFixPrompt([span({ spanId: "r", parentSpanId: "", spanType: "agent" }), span({ spanId: "f", ...over })])!;

  it("suggests backoff for a provider overload", () => {
    expect(likelyOf(failing({ modelId: "gpt-5-mini", errorType: "InternalServerError", errorMessage: "503 Service Unavailable: the model is overloaded" }))).toContain("backoff");
  });

  it("points a tool argument error at validation", () => {
    expect(likelyOf(failing({ spanType: "tool_call", toolName: "create_shipment", errorType: "ValidationError", errorMessage: "zip must match 5 digits" }))).toMatch(/validat/i);
  });

  it("adds no section when no rule matches the error", () => {
    expect(failing({ spanType: "tool_call", toolName: "crunch", errorType: "WeirdError", errorMessage: "flux capacitor drifted" })).not.toContain("## Likely cause and fix");
  });
});

describe("direction for repeated and multiple failures", () => {
  const root = span({ spanId: "r", parentSpanId: "", spanType: "agent", createdAt: "2026-01-01T00:00:00.000Z" });
  const tool = (id: string, name: string, at: number, message: string) =>
    span({ spanId: id, spanType: "tool_call", toolName: name, errorType: "ToolError", errorMessage: message, input: `{"n":${at}}`, createdAt: `2026-01-01T00:00:${String(at).padStart(2, "0")}.000Z` });

  it("tells the agent to cap a call that failed the same way again and again", () => {
    const prompt = buildFixPrompt([root, tool("e", "edit_file", 1, "patch does not apply"), ...[2, 3, 4, 5].map((n) => tool(`t${n}`, "run_tests", n, "AssertionError: expected 3 to equal 4"))])!;
    expect(prompt).toContain("Cap how many times it may run with the same failure");
    expect(prompt).toContain("a different edit is needed");
  });

  it("tells the agent to fix independent failures one by one", () => {
    const prompt = buildFixPrompt([root, tool("a", "get_order", 1, "404 Not Found"), tool("b", "send_email", 2, "field subject is required")])!;
    expect(prompt).toContain("fix each one on its own");
    expect(prompt).not.toContain("Cap how many times");
  });

  it("adds neither for a single failure", () => {
    const prompt = buildFixPrompt([root, tool("a", "get_order", 1, "404 Not Found")])!;
    expect(prompt).not.toContain("Cap how many times");
    expect(prompt).not.toContain("fix each one on its own");
  });
});
