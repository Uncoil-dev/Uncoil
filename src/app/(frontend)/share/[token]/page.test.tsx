import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, test, vi } from "vitest";
import { CostCeilingError } from "../../../../../packages/ts-sdk/src/index";
import { GuardStopError, type GuardReceipt } from "../../../../../packages/ts-sdk/src/guard";

const services = vi.hoisted(() => ({ shared: {} as Record<string, unknown>, rows: [] as Record<string, unknown>[] }));
vi.mock("convex/browser", () => ({ ConvexHttpClient: class { query = async () => services.shared; } }));
vi.mock("@/lib/tinybird", () => ({ getSpansForRun: async () => services.rows }));

import SharedTracePage, { generateMetadata } from "./page";

const receipt: GuardReceipt = {
  primitive: "cost_cap", reason: "max_cost_usd", message: "The run reached its cost limit.", threshold: 0.05, observed: 0.0523,
  spent: { costUsd: 0.0523, tokens: 1665, steps: 3, durationMs: 900 }, trail: [], failedClosed: false, stoppedAt: "2026-01-01T00:00:00Z",
} as GuardReceipt;
const row = (values: Record<string, unknown>) => ({ spanId: "s", parentSpanId: "", spanType: "llm_call", input: "", output: "", errorMessage: "", latencyMs: 10, costUsd: 0.0523, inputTokens: 1600, outputTokens: 65, metadata: "{}", createdAt: "2026-01-01 00:00:00", ...values });
const params = Promise.resolve({ token: "t" });
/** Everything the page sends to the browser, with the link preview. */
const sent = async () => JSON.stringify([(await SharedTracePage({ params })).props, await generateMetadata({ params })]);

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_CONVEX_URL", "https://convex.test");
  services.shared = { runId: "r", projectId: "p", status: "failed", spanCount: 1, totalCostUsd: 0.0523, startedAt: "2026-01-01T00:00:00Z" };
  services.rows = [row({})];
});

test("a link that hides cost sends no cost or token figure, also not in the errors our spend limits write", async () => {
  const stopped = new GuardStopError(receipt).message;
  // The Python SDK writes large counts in short form.
  const python = "Uncoil guard stopped the run (cost_cap): Limit reached. [reason max_tokens; limit 1e+06 tokens; reached 1.23457e+06 tokens; spent $0.0523, 1234567 tokens, 3 steps]";
  const ceiling = new CostCeilingError(false, 0.0523, 0.05).message;
  services.rows = [row({ errorMessage: stopped, output: stopped }), row({ errorMessage: ceiling, output: JSON.stringify({ error: ceiling }) }), row({ errorMessage: python })];
  expect(await sent()).toMatch(/0\.0523[\s\S]*1665 tokens/);

  services.shared = { ...services.shared, totalCostUsd: null };
  const hidden = await sent();
  expect(hidden).not.toMatch(/0\.05|1665|1600|1e\+|1\.23|12345|\$/);
  expect(hidden).toContain("spent [hidden], [hidden] tokens, 3 steps]");
});

test.each([[0.0523, /\$0\.0523\+/], [0, /No price yet/]])("a link that hides cost does not say that a price is missing either (known part: %s)", async (known, words) => {
  services.shared = { ...services.shared, totalCostUsd: known, unknownCostSteps: 1 };
  services.rows = [row({ costUsd: 0, metadata: '{"costSource":"none"}' })];
  const [, preview] = JSON.parse(await sent());
  expect(preview.title).toMatch(words);
  expect(await sent()).toContain('"cost":"No price yet"');

  // The steps still carry their own marks when the cost is hidden.
  services.shared = { ...services.shared, totalCostUsd: null, unknownCostSteps: 0 };
  expect(await sent()).not.toMatch(/no price|unknown/i);
});

test("prices the agent talked about stay on a link that hides cost", async () => {
  services.shared = { ...services.shared, totalCostUsd: null };
  services.rows = [row({ traceName: "agent reply", output: "A haircut is $45." })];
  expect(await sent()).toContain("$45");
});

test("a step name is cleaned of secrets, and left out when the link hides text", async () => {
  services.rows = [row({ traceName: "mail lena@example.com" }), row({ traceName: "caller", input: "Hello" })];
  // Made before the page showed names: it stays as it was when it was shared.
  expect(await sent()).not.toMatch(/mail |"label":"caller"/);

  services.shared = { ...services.shared, showNames: true };
  expect(await sent()).not.toContain("lena@example.com");
  expect(await sent()).toContain("mail ");

  services.shared = { ...services.shared, hideContent: true };
  const hidden = await sent();
  expect(hidden).not.toContain("mail ");
  expect(hidden).toContain('"label":"caller"');
  expect(hidden).not.toContain("Hello");
});

// Built from parts so the key scan does not take it for a real key.
const PLANTED_KEY = ["sk", "live", "planted1234567890"].join("_");
const refused = "refund for ord_8812 rejected: amount must be a number above 0, got undefined";
const PRIVATE = { runId: "run_private", projectId: "project_private", endUserId: "user_private", sessionId: "session_private", tags: ["github:private/repo"], environment: "env_private", release: "release_private", metadata: '{"plan":"metadata_private"}', attachments: "attachment_private" };
const failedRun = () => [
  row({ ...PRIVATE, spanId: "root", spanType: "agent", traceName: "practice-refund", input: "I want my money back for order ord_8812, mail lena@example.com", errorType: "Error", errorMessage: refused, createdAt: "2026-01-01 00:00:00" }),
  row({ ...PRIVATE, spanId: "find", parentSpanId: "root", spanType: "tool", toolName: "find_order", input: '{"orderId":"ord_8812"}', output: JSON.stringify({ id: "ord_8812", total: { amount: 49 }, api_key: PLANTED_KEY }), createdAt: "2026-01-01 00:00:01" }),
  row({ ...PRIVATE, spanId: "refund", parentSpanId: "root", spanType: "tool", toolName: "issue_refund", input: '{"orderId":"ord_8812"}', output: JSON.stringify({ error: refused }), errorType: "Error", errorMessage: refused, stackTrace: "Error: x\n    at issueRefund (/home/stack_private/tools_private.js:14:11)", createdAt: "2026-01-01 00:00:02" }),
];
const failedPage = async (link: object = {}) => {
  services.shared = { ...services.shared, runId: "run_private", projectId: "project_private", spanCount: 3, showNames: true, expiresAt: Date.UTC(2026, 0, 3, 12), ...link };
  services.rows = failedRun();
  const page = await SharedTracePage({ params });
  return { html: renderToStaticMarkup(page), all: `${JSON.stringify(page.props)}${renderToStaticMarkup(page)}${JSON.stringify(await generateMetadata({ params }))}`, text: page.props.failure?.text as string | undefined };
};

test("a failed run says what broke and hands over a text, with nothing private in the page or the text", async () => {
  const { html, all, text } = await failedPage();
  expect(html.split("<").map((part) => part.slice(part.indexOf(">") + 1)).join("")).toContain("issue_refund got no amountfind_order, the step before, returned total.amount: 49.");
  expect(html).toContain("Private link, works until Jan 3");
  expect(text).toContain("issue_refund");
  expect(text).toContain("I want my money back");
  expect(text).not.toContain("The run in Uncoil");
  expect(all.match(/\w*_private|private\/repo|lena@example\.com|sk_live_\w+|dashboard/g)).toBeNull();
});

test("a failed run on a link that hides text names the failed step and offers nothing to fix it with", async () => {
  const { html, all, text } = await failedPage({ hideContent: true });
  expect(text).toBeUndefined();
  expect(html).toContain("issue_refund</span><span> failed");
  expect(html).toContain("Ask for a link that shows them");
  expect(html).not.toContain("Copy fix");
  expect(all).not.toMatch(/ord_8812|amount|money back|practice-refund/);
});

test("a run that went on after a failed step is not called failed, and one that got past it keeps the plain page", async () => {
  services.shared = { ...services.shared, status: "completed" };
  services.rows = [...failedRun().slice(1), row({ spanId: "end", spanType: "run_end", createdAt: "2026-01-01 00:00:05" })];
  const wentOn = renderToStaticMarkup(await SharedTracePage({ params }));
  expect(wentOn).toContain("but the run went on after it");
  expect(wentOn).not.toContain("a failed run of an AI agent");

  services.rows = [row({ spanType: "tool", toolName: "find_order", output: "{}" })];
  expect(renderToStaticMarkup(await SharedTracePage({ params }))).toContain("Steps, in order");
});

test("the text says nothing about a model call's own name or what the retries cost", async () => {
  const limited = { spanType: "llm", modelId: "gpt-5", toolName: "Lena Smith case", errorType: "RateLimitError", errorMessage: "429 rate limit" };
  await failedPage();
services.rows = [row({ ...limited, spanId: "a", parentSpanId: "root" }), row({ spanId: "b", parentSpanId: "root", spanType: "llm", modelId: "gpt-5", toolName: "Lena Smith case", costUsd: 0.42, createdAt: "2026-01-01 00:00:09" })];
  const all = await sent();
  expect(all).toContain("rate-limited the agent at step");
  expect(all).not.toMatch(/Lena|retries that followed/);
});

test("on a link that hides text, the hidden words don't change what the page says", async () => {
  const said = async (rootError: string) => {
    services.shared = { ...services.shared, hideContent: true };
    services.rows = [row({ spanId: "root", spanType: "agent", errorType: "Error", errorMessage: rootError }), ...["alpha", "beta"].map((name, i) => row({ spanId: name, parentSpanId: "root", spanType: "tool", toolName: name, input: name, errorType: `${name}Error`, errorMessage: `${name} broke badly`, createdAt: `2026-01-01 00:00:0${i + 1}` }))];
    return sent();
  };
  expect(await said("alpha broke badly")).toBe(await said("beta broke badly"));
});

test("a failure that a retry got past after the listed steps is not shown as the end of the run", async () => {
  const fetched = { spanType: "tool", toolName: "fetch", input: '{"id":"a1"}' };
  const at = (i: number) => new Date(Date.UTC(2026, 0, 1) + i * 1000).toISOString();
  services.rows = [row({ ...fetched, spanId: "bad", errorType: "Error", errorMessage: "refused", createdAt: at(0) }), ...Array.from({ length: 505 }, (_, i) => row({ spanId: `s${i}`, spanType: "tool", toolName: "other", createdAt: at(i + 1) })), row({ ...fetched, spanId: "good", output: "{}", createdAt: at(600) })];
  expect((await SharedTracePage({ params })).props.failure).toBeNull();
});
