import { readdirSync, readFileSync } from "node:fs";
import { afterEach, expect, it, vi } from "vitest";
import { HOSTED_AI } from "./hosted-ai";
import { hostedAltKey, hostedKey, hostedService } from "./hosted-keys";
import { altTarget, chainCalls } from "./llm-chain";

afterEach(() => vi.unstubAllEnvs());

it("skips a key of a company that the AI switch does not name", () => {
  vi.stubEnv("UNCOIL_ASK_AI_API_KEY", "sk-ant-test");
  vi.stubEnv("OPENAI_API_KEY", "sk-test");
  expect(HOSTED_AI.host).toBe("api.eu.mistral.ai");
  expect(hostedKey("UNCOIL_ASK_AI_API_KEY", "OPENAI_API_KEY")).toBeUndefined();
});

it("needs only the key of the named service, and then ignores older settings for another one", () => {
  vi.stubEnv("ASK_AI_ALT_API_KEY", "old");
  vi.stubEnv("ASK_AI_ALT_BASE_URL", "https://stopped-plan.example/v1");
  vi.stubEnv("MISTRAL_API_KEY", " new ");
  expect(hostedAltKey()).toBe("new");
  expect(hostedService()?.baseUrl).toBe(`https://${HOSTED_AI.host}/v1`);
  expect(altTarget("t", "old-model")).toMatchObject({ url: `https://${HOSTED_AI.host}/v1/chat/completions`, model: hostedService()?.model });
  expect(chainCalls({ alt: "new" }, { alt: "old-model" }, { system: "", user: "", maxOutputTokens: 1 })[0]).toMatchObject({ model: hostedService()?.model, price: hostedService()?.price });
});

it("uses the alternate provider only at the address that the AI switch names", () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubEnv("ASK_AI_ALT_API_KEY", "alt");
  for (const [url, key] of [[`https://${HOSTED_AI.host}/v1`, "alt"], [`http://${HOSTED_AI.host}/v1`, undefined], [`https://${HOSTED_AI.host}.evil.example/v1`, undefined], ["", undefined]]) {
    vi.stubEnv("ASK_AI_ALT_BASE_URL", url!);
    expect(hostedAltKey()).toBe(key);
  }
});

it("uses any key its owner set on a self-hosted copy", () => {
  vi.stubEnv("UNCOIL_SELF_HOSTED", "true");
  for (const name of ["SITE_URL", "NEXT_PUBLIC_SITE_URL"]) vi.stubEnv(name, "https://traces.acme.example");
  vi.stubEnv("ANTHROPIC_API_KEY", "sk-ant-test");
  vi.stubEnv("ASK_AI_ALT_API_KEY", "alt");
  vi.stubEnv("ASK_AI_ALT_BASE_URL", "https://llm.acme.example/v1");
  expect([hostedKey("ANTHROPIC_API_KEY"), hostedAltKey()]).toEqual(["sk-ant-test", "alt"]);
});

it("is the only place that reads a model key, so no route can go around the switch", () => {
  const files = ["src/app", "src/lib", "src/inngest", "convex"].flatMap((folder) => readdirSync(folder, { recursive: true, encoding: "utf8" }).map((file) => `${folder}/${file}`)).filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file));
  expect(files.length).toBeGreaterThan(300);
  expect(files.filter((file) => /process\.env\.(OPENAI|ANTHROPIC|MISTRAL|\w+_(ASK_AI|EMBEDDINGS|ASSISTANT_OPENAI))_API_KEY/.test(readFileSync(file, "utf8")))).toEqual(["src/lib/hosted-keys.ts"]);
});
