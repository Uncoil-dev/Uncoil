import { convexTest } from "convex-test";
import { afterEach, expect, test, vi } from "vitest";
import authSchema from "./betterAuth/schema";
import schema from "./schema";

// Better Auth skips its address check when it sees a test run, so it is loaded as it runs for real.
vi.hoisted(() => { Object.assign(process.env, { NODE_ENV: "production", TEST: "" }); });
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

const OWN = ["/dashboard", "https://eu.cloud.uncoil.dev/dashboard", "https://www.uncoil.dev/dashboard", "https://admin.uncoil.dev/dashboard", "http://localhost:3000/dashboard"];
const OTHER = ["https://example.com", "//example.com"];

test("return addresses in sign-in requests: each of our own sites is accepted", async () => {
  vi.stubEnv("BETTER_AUTH_SECRET", "test-secret-".padEnd(40, "x"));
  vi.stubEnv("SITE_URL", "https://eu.cloud.uncoil.dev");
  vi.stubEnv("GITHUB_CLIENT_ID", "id");
  vi.stubEnv("GITHUB_CLIENT_SECRET", "secret");
  vi.stubGlobal("fetch", async () => Response.json({}));
  const t = convexTest(schema, import.meta.glob("./**/*.ts"));
  t.registerComponent("betterAuth", authSchema, import.meta.glob("./betterAuth/**/*.ts"));
  let caller = 0;
  const ask = async (path: string, body: object, origin = "https://eu.cloud.uncoil.dev") => (await t.fetch(`/api/auth${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", origin, cookie: "a=b", "cf-connecting-ip": `203.0.113.${caller++ % 250}`, "x-better-auth-forwarded-host": "eu.cloud.uncoil.dev", "x-better-auth-forwarded-proto": "https" },
    body: JSON.stringify(body),
  })).status;
  const email = "nobody@example.com";
  const uses: [string, (to: string) => object][] = [
    ["/request-password-reset", (redirectTo) => ({ email, redirectTo })],
    ["/send-verification-email", (callbackURL) => ({ email, callbackURL })],
    ["/sign-in/social", (callbackURL) => ({ provider: "github", callbackURL })],
    ["/sign-in/social", (errorCallbackURL) => ({ provider: "github", callbackURL: "/dashboard", errorCallbackURL })],
    ["/sign-in/social", (newUserCallbackURL) => ({ provider: "github", callbackURL: "/dashboard", newUserCallbackURL })],
  ];
  for (const [path, body] of uses) {
    for (const own of OWN) expect(await ask(path, body(own)), `${path} ${own}`).toBe(200);
    for (const other of OTHER) expect(await ask(path, body(other)), `${path} ${other}`).toBe(403);
  }
}, 60_000);
