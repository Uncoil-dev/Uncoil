import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { HOSTED_AI } from "./hosted-ai";

const judgesAnswer = vi.hoisted(() => vi.fn(async () => true));
vi.mock("@/lib/convex", () => ({ getConvexClient: () => ({ action: judgesAnswer }) }));
import { hostedChatWorks, hostedJudgesWork } from "./hosted-ai-ready";

const answers = (ok: boolean) => vi.fn(async () => Response.json(ok ? { choices: [{ message: { content: "ok" } }] } : { error: { message: "quota" } }, { status: ok ? 200 : 429 }));
const MINUTE = 60_000;

beforeEach(() => {
  hostedChatWorks.forget();
  hostedJudgesWork.forget();
  for (const name of ["UNCOIL_ASK_AI_API_KEY", "TRACIFY_ASK_AI_API_KEY", "OPENAI_API_KEY", "ASK_AI_ALT_API_KEY", "MISTRAL_API_KEY"]) vi.stubEnv(name, "");
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it("says no without a usable key, and sends nothing", async () => {
  const fetch = answers(true);
  vi.stubGlobal("fetch", fetch);
  vi.stubEnv("ASK_AI_ALT_API_KEY", "alt");
  vi.stubEnv("ASK_AI_ALT_BASE_URL", "https://stopped-plan.example/v1");
  expect(await hostedChatWorks()).toBe(false);
  expect(await hostedJudgesWork()).toBe(false);
  expect(fetch).not.toHaveBeenCalled();
});

it("comes back by itself a minute after the service answers again", async () => {
  vi.stubEnv("MISTRAL_API_KEY", "test");
  vi.stubGlobal("fetch", answers(false));
  const start = Date.now();
  expect(await hostedChatWorks(start)).toBe(false);
  const working = answers(true);
  vi.stubGlobal("fetch", working);
  expect(await hostedChatWorks(start + MINUTE / 2)).toBe(false);
  expect(await hostedChatWorks(start + MINUTE)).toBe(true);
  expect(await hostedChatWorks(start + 5 * MINUTE)).toBe(true);
  expect(working).toHaveBeenCalledTimes(1);
});

it("asks the alternate service at its own address, with the model that is allowed there", async () => {
  const fetch = answers(true);
  vi.stubGlobal("fetch", fetch);
  vi.stubEnv("ASK_AI_ALT_API_KEY", "alt");
  vi.stubEnv("ASK_AI_ALT_BASE_URL", `https://${HOSTED_AI.host}/v1`);
  vi.stubEnv("ASK_AI_ALT_MODEL", "small");
  vi.stubEnv("ASK_AI_ALT_MODELS_ALLOWED", "small");
  expect(await hostedChatWorks()).toBe(true);
  const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
  expect(url).toBe(`https://${HOSTED_AI.host}/v1/chat/completions`);
  expect(JSON.parse(String(init.body)).model).toBe("small");
});
