import assert from "node:assert/strict";
import { register } from "node:module";
import test, { beforeEach, afterEach } from "node:test";

// project-llm.ts imports path-aliased modules plain Node cannot resolve, so a
// resolve hook swaps them for small stubs driven through globalThis.
const stubs: Record<string, string> = {
  "convex/_generated/api": `export const api = { llmConnections: { getDefaultSecret: "getDefaultSecret" } };`,
  "@/lib/integration-crypto": `
    export const decryptIntegrationSecret = async (cipher, key, ctx, strict) => {
      globalThis.__decrypts.push([cipher, key, ctx, strict]);
      if (globalThis.__decryptError) throw globalThis.__decryptError;
      return "plain:" + cipher;
    };`,
};
const hooks = `
  const stubs = ${JSON.stringify(stubs)};
  export async function resolve(specifier, context, next) {
    if (specifier in stubs) {
      return { url: "data:text/javascript," + encodeURIComponent(stubs[specifier]), shortCircuit: true };
    }
    return next(specifier, context);
  }`;
register("data:text/javascript," + encodeURIComponent(hooks));

const g = globalThis as unknown as { __decrypts: unknown[][]; __decryptError: unknown };
g.__decrypts = [];
const { ConnectionNotCheckedError, chatUrl, connectionKey, getProjectLlm } = await import("./project-llm.ts");

type Client = Parameters<typeof getProjectLlm>[0];
const fakeClient = (query: (...args: unknown[]) => Promise<unknown>) => ({ query }) as unknown as Client;
const secret = { ciphertext: "ct", baseUrl: "https://llm.example.test/v1", defaultModel: "m-1", provider: "custom" };

const originalKey = process.env.UNCOIL_CONNECTION_KEY;
const originalWarn = console.warn;
let warnings: unknown[][];

beforeEach(() => {
  g.__decrypts = [];
  g.__decryptError = undefined;
  warnings = [];
  console.warn = (...args: unknown[]) => void warnings.push(args);
  process.env.UNCOIL_CONNECTION_KEY = ["k", "e", "y"].join("");
});

afterEach(() => {
  console.warn = originalWarn;
  if (originalKey === undefined) delete process.env.UNCOIL_CONNECTION_KEY;
  else process.env.UNCOIL_CONNECTION_KEY = originalKey;
});

test("connectionKey trims whitespace and defaults to empty", () => {
  process.env.UNCOIL_CONNECTION_KEY = "  abc  ";
  assert.equal(connectionKey(), "abc");
  process.env.UNCOIL_CONNECTION_KEY = "   ";
  assert.equal(connectionKey(), "");
  delete process.env.UNCOIL_CONNECTION_KEY;
  assert.equal(connectionKey(), "");
});

test("chatUrl strips trailing slashes before appending the path", () => {
  assert.equal(chatUrl("https://a.test/v1"), "https://a.test/v1/chat/completions");
  assert.equal(chatUrl("https://a.test/v1///"), "https://a.test/v1/chat/completions");
});

test("getProjectLlm refuses a saved connection when the server has no key to open it", async () => {
  delete process.env.UNCOIL_CONNECTION_KEY;
  assert.equal(await getProjectLlm(fakeClient(async () => null), "p1"), null);
  await assert.rejects(getProjectLlm(fakeClient(async () => secret), "p1"), /can't open its key.*Project settings/);
});

test("getProjectLlm returns null when the project has no default connection", async () => {
  assert.equal(await getProjectLlm(fakeClient(async () => null), "p1"), null);
  assert.equal(g.__decrypts.length, 0);
});

test("getProjectLlm decrypts the secret and maps the connection", async () => {
  const args: unknown[][] = [];
  process.env.UNCOIL_RETENTION_SECRET = "job-secret-xxxx";
  const result = await getProjectLlm(fakeClient(async (...a) => { args.push(a); return secret; }), "p1");
  assert.deepEqual(result, { apiKey: "plain:ct", baseUrl: secret.baseUrl, model: "m-1", provider: "custom" });
  assert.deepEqual(args[0], ["getDefaultSecret", { projectId: "p1", jobSecret: "job-secret-xxxx" }]);
  assert.deepEqual(g.__decrypts[0], ["ct", "key", "p1", true]);
});

test("getProjectLlm keeps a null default model", async () => {
  const result = await getProjectLlm(fakeClient(async () => ({ ...secret, defaultModel: null })), "p1");
  assert.equal(result?.model, null);
});

test("getProjectLlm stops, without the raw error, when the lookup fails", async () => {
  await assert.rejects(getProjectLlm(fakeClient(async () => { throw new Error("boom"); }), "p1"), (error: Error) => error instanceof ConnectionNotCheckedError && /couldn't check/.test(error.message) && !error.message.includes("boom"));
  assert.deepEqual(warnings[0], ["Project model connection could not be used:", "boom"]);
});

test("getProjectLlm stops when the saved key can't be opened, including non-Error throws", async () => {
  g.__decryptError = "bad-cipher";
  await assert.rejects(getProjectLlm(fakeClient(async () => secret), "p1"), (error: Error) => !(error instanceof ConnectionNotCheckedError) && /can't open its key/.test(error.message));
  assert.equal(warnings[0][1], "bad-cipher");
});

test("getProjectLlm stops at stored addresses that are not public https, without decrypting", async () => {
  for (const baseUrl of ["http://llm.example.test/v1", "https://169.254.169.254/latest", "https://localhost./v1", "https://10.0.0.5/v1", "https://db.internal./v1", "https://10.0.0.5.nip.io/v1", "not a url"]) {
    await assert.rejects(getProjectLlm(fakeClient(async () => ({ ...secret, baseUrl })), "p1"), /can't call its address/, baseUrl);
  }
  assert.equal(g.__decrypts.length, 0);
});
