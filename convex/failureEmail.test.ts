import { convexTest } from "convex-test";
import { afterEach, expect, test, vi } from "vitest";
import { components, internal } from "./_generated/api";
import authSchema from "./betterAuth/schema";
import schema from "./schema";
const modules = import.meta.glob("./**/*.ts");

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

test("a failed run emails the project owner's address", async () => {
  vi.stubEnv("RESEND_API_KEY", "re_test");
  vi.stubEnv("UNCOIL_API_KEY_HASH_SECRET", "test-secret");
  const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}", { status: 200 }));
  const t = convexTest(schema, modules);
  t.registerComponent("betterAuth", authSchema, import.meta.glob("./betterAuth/**/*.ts"));
  const now = Date.now();
  const user = (await t.mutation(components.betterAuth.adapter.create, {
    input: { model: "user", data: { name: "Owner", email: "owner@example.com", emailVerified: true, createdAt: now, updatedAt: now } },
  } as never)) as { _id: string };
  const projectId = await t.run((ctx) => ctx.db.insert("projects", { name: "Demo", ownerId: user._id, clerkUserId: user._id }));

  await t.action(internal.failureEmail.send, { projectId, runId: "run_1", cameBack: false, message: "Tool call timed out" });

  const resend = fetchMock.mock.calls.find(([url]) => String(url) === "https://api.resend.com/emails");
  expect(resend).toBeDefined();
  expect(JSON.parse(String(resend?.[1]?.body)).to).toEqual(["owner@example.com"]);
});

test("near the email plan's daily cap a failed-run email goes through the backup provider, so sign-in mail keeps the rest", async () => {
  vi.stubEnv("RESEND_API_KEY", "re_test");
  vi.stubEnv("BREVO_API_KEY", "brevo_test");
  vi.stubEnv("UNCOIL_API_KEY_HASH_SECRET", "test-secret");
  const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => new Response(JSON.stringify(String(url).endsWith("/usage") ? { emails: { daily: { used: 80, limit: 100 } } } : {}), { status: 200 }));
  const t = convexTest(schema, modules);
  t.registerComponent("betterAuth", authSchema, import.meta.glob("./betterAuth/**/*.ts"));
  const now = Date.now();
  const user = (await t.mutation(components.betterAuth.adapter.create, {
    input: { model: "user", data: { name: "Owner", email: "owner@example.com", emailVerified: true, createdAt: now, updatedAt: now } },
  } as never)) as { _id: string };
  const projectId = await t.run((ctx) => ctx.db.insert("projects", { name: "Demo", ownerId: user._id }));
  await t.action(internal.failureEmail.send, { projectId, runId: "run_1", cameBack: false, message: "boom" });
  const sentTo = fetchMock.mock.calls.map(([url]) => String(url)).filter((url) => !url.endsWith("/usage"));
  expect(sentTo).toEqual(["https://api.brevo.com/v3/smtp/email"]);

  // With error emails kept in the EU, Resend is only the backup and gets the email without the error.
  vi.stubEnv("ERROR_EMAILS_VIA_BREVO", "1");
  vi.spyOn(console, "error").mockImplementation(() => {});
  fetchMock.mockClear();
  fetchMock.mockImplementation(async (url) => new Response("{}", { status: String(url).includes("brevo") ? 500 : 200 }));
  const other = await t.run((ctx) => ctx.db.insert("projects", { name: "Other", ownerId: user._id }));
  await t.action(internal.failureEmail.send, { projectId: other, runId: "run_2", cameBack: false, message: "card of Ann declined" });
  const bodies = fetchMock.mock.calls.filter(([url]) => !String(url).endsWith("/usage")).map(([url, init]) => [String(url), String(init?.body)]);
  expect(bodies.map(([url]) => url)).toEqual(["https://api.brevo.com/v3/smtp/email", "https://api.resend.com/emails"]);
  expect(bodies[0][1]).toContain("card of Ann declined");
  expect(bodies[1][1]).not.toContain("Ann");
  expect(bodies[1][1]).toContain("The error text is not in this email");
});
