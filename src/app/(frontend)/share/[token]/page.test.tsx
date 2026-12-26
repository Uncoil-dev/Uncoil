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

test.each([[0.0523, /\+ unknown/], [0, /cost unknown/]])("a link that hides cost does not say that a cost is unknown either (known part: %s)", async (known, words) => {
  services.shared = { ...services.shared, totalCostUsd: known, unknownCostSteps: 1 };
  services.rows = [row({ costUsd: 0, metadata: '{"costSource":"none"}' })];
  const [, preview] = JSON.parse(await sent());
  expect(preview.title).toMatch(words);
  expect(await sent()).toContain('"cost":"cost unknown"');

  // The steps still carry their own marks when the cost is hidden.
  services.shared = { ...services.shared, totalCostUsd: null, unknownCostSteps: 0 };
  expect(await sent()).not.toMatch(/unknown/i);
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
