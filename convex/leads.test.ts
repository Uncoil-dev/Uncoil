import { convexTest } from "convex-test";
import { expect, test, vi } from "vitest";
import { api, components } from "./_generated/api";
import authSchema from "./betterAuth/schema";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");
// A test backend with one signed-in account that passed the admin code.
// Admin data needs the email on the admin list, verified, and the code passed in this sign-in.
async function withAccount(email: string, emailVerified = true) {
  process.env.UNCOIL_LIBRARY_ADMIN_EMAILS = "admin@example.com";
  const t = convexTest(schema, modules);
  t.registerComponent("betterAuth", authSchema, import.meta.glob("./betterAuth/**/*.ts"));
  const now = Date.now();
  const user = (await t.mutation(components.betterAuth.adapter.create, {
    input: { model: "user", data: { name: email, email, emailVerified, createdAt: now, updatedAt: now } } as never,
  })) as { _id: string };
  await t.run((ctx) => ctx.db.insert("adminStepUps", { email, sessionId: "session-1", expiresAt: now + 3600_000 }));
  return { t, admin: t.withIdentity({ subject: user._id, email, sessionId: "session-1" }) };
}

const lead = { name: "Test User", email: "jane@acme.io", intent: "contact", message: "A useful request", marketingConsent: false, sourcePath: "/contact" };

test("unauthorized users cannot list or mutate leads", async () => {
  const t = convexTest(schema, modules);
  await expect(t.query(api.leads.list, {})).rejects.toThrow("Admin access required");
  const id = await t.mutation(api.leads.submit, lead);
  await expect(t.mutation(api.leads.updateStatus, { leadId: id, status: "contacted" })).rejects.toThrow("Admin access required");
  await expect(t.mutation(api.leads.addNote, { leadId: id, body: "no" })).rejects.toThrow("Admin access required");
});

test("admins can transition, assign, and annotate a lead, and each change is in the admin audit log", async () => {
  const { t, admin } = await withAccount("admin@example.com");
  const id = await t.mutation(api.leads.submit, lead);
  await admin.mutation(api.leads.updateStatus, { leadId: id, status: "qualified", assignedTo: "owner@example.com" });
  await admin.mutation(api.leads.addNote, { leadId: id, body: "Follow up this week" });
  await expect(admin.query(api.leads.list, { status: "qualified" })).resolves.toHaveLength(1);
  await expect(admin.query(api.leads.listNotes, { leadId: id })).resolves.toMatchObject([{ body: "Follow up this week", author: "admin@example.com" }]);
  const log = await t.run((ctx) => ctx.db.query("adminAuditLog").collect());
  expect(log).toMatchObject([
    { actorEmail: "admin@example.com", action: "lead.update", targetId: id, before: JSON.stringify({ status: "new" }), after: JSON.stringify({ status: "qualified", assignedTo: "owner@example.com" }) },
    { actorEmail: "admin@example.com", action: "lead.note", targetId: id },
  ]);
});

test("an admin-listed account whose email is not verified cannot read or change leads", async () => {
  const { t, admin } = await withAccount("admin@example.com", false);
  const id = await t.mutation(api.leads.submit, lead);
  await expect(admin.query(api.leads.list, {})).rejects.toThrow("Admin access required");
  await expect(admin.mutation(api.leads.updateStatus, { leadId: id, status: "contacted" })).rejects.toThrow("Admin access required");
  expect(await t.run((ctx) => ctx.db.query("adminAuditLog").collect())).toEqual([]);
});

test("blank notes are rejected and duplicate keys are idempotent", async () => {
  const { t, admin } = await withAccount("admin@example.com");
  const first = await t.mutation(api.leads.submit, { ...lead, dedupeKey: "same-key" });
  await expect(admin.mutation(api.leads.addNote, { leadId: first, body: "   " })).rejects.toThrow("Note must contain");
  const second = await t.mutation(api.leads.submit, { ...lead, dedupeKey: "same-key" });
  expect(second).toBe(first);
});

test("authorized empty lead list is empty", async () => {
  const { admin } = await withAccount("admin@example.com");
  await expect(admin.query(api.leads.list, {})).resolves.toEqual([]);
});

test("a new lead is emailed to the founder with the visitor as reply-to", async () => {
  vi.useFakeTimers();
  process.env.RESEND_API_KEY = "re_test";
  const sent: Record<string, unknown>[] = [];
  vi.stubGlobal("fetch", async (_url: string, init: { body: string }) => { sent.push(JSON.parse(init.body)); return new Response("{}", { status: 200 }); });
  try {
    const t = convexTest(schema, modules);
    const id = await t.mutation(api.leads.submit, { ...lead, company: "Acme", message: "Our agent loops on refunds" });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ to: ["kb@uncoil.dev"], reply_to: "jane@acme.io" });
    expect(String(sent[0].text)).toContain("Our agent loops on refunds");
    const stored = await t.run((ctx) => ctx.db.get(id));
    expect(stored?.internalEmailStatus).toBe("sent");
  } finally {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    delete process.env.RESEND_API_KEY;
  }
});

test("a self-hosted copy without its own inbox stores the lead and does not mail Uncoil", async () => {
  vi.useFakeTimers();
  vi.stubEnv("RESEND_API_KEY", "re_test");
  vi.stubEnv("SITE_URL", "https://traces.acme.example");
  const fetched = vi.fn(async () => new Response("{}", { status: 200 }));
  vi.stubGlobal("fetch", fetched);
  try {
    const t = convexTest(schema, modules);
    const id = await t.mutation(api.leads.submit, { ...lead, message: "Hello" });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(fetched).not.toHaveBeenCalled();
    expect((await t.run((ctx) => ctx.db.get(id)))?.internalEmailStatus).toBe("failed");
  } finally {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.useRealTimers();
  }
});

test("leads from reserved test domains are stored but never emailed", async () => {
  const t = convexTest(schema, modules);
  for (const email of ["lead-1@example.com", "x@qa.example.org", "a@b.test", "c@d.invalid"]) {
    const id = await t.mutation(api.leads.submit, { ...lead, email, message: `from ${email}` });
    await expect(t.run((ctx) => ctx.db.get(id))).resolves.toMatchObject({ internalEmailStatus: "skipped" });
  }
  const scheduled = await t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect());
  expect(scheduled).toHaveLength(0);
});

test("a lead sent straight to the backend has the same limits as the form", async () => {
  const t = convexTest(schema, modules);
  await expect(t.mutation(api.leads.submit, { ...lead, message: "a".repeat(4001) })).rejects.toThrow("Message is too long");
  await expect(t.mutation(api.leads.submit, { ...lead, email: "not an address" })).rejects.toThrow("valid email");
  await expect(t.mutation(api.leads.submit, { ...lead, dedupeKey: "a".repeat(65) })).rejects.toThrow("Invalid request");
  expect(await t.run((ctx) => ctx.db.query("leadSubmissions").collect())).toEqual([]);
  // Blank space around a short text is not stored.
  await t.mutation(api.leads.submit, { ...lead, message: `hi${" ".repeat(5000)}` });
  expect((await t.run((ctx) => ctx.db.query("leadSubmissions").collect())).map((row) => row.message)).toEqual(["hi"]);
});

test("one sender is cut off after five leads in an hour", async () => {
  const t = convexTest(schema, modules);
  for (let i = 0; i < 5; i += 1) await t.mutation(api.leads.submit, { ...lead, message: `try ${i}`, sourceKey: "ip-hash" });
  await expect(t.mutation(api.leads.submit, { ...lead, message: "try 6", sourceKey: "ip-hash" })).rejects.toThrow("Too many requests");
  await expect(t.mutation(api.leads.submit, { ...lead, message: "other sender", sourceKey: "other-hash" })).resolves.toBeTruthy();
});

test("past twenty leads an hour, new leads are stored but not emailed", async () => {
  const t = convexTest(schema, modules);
  for (let i = 0; i < 20; i += 1) await t.mutation(api.leads.submit, { ...lead, message: `lead ${i}`, sourceKey: `s${i}` });
  await t.mutation(api.leads.submit, { ...lead, message: "lead 21", sourceKey: "s21" });
  const scheduled = await t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect());
  expect(scheduled).toHaveLength(20);
});

test("old browser probes do not crowd real contacts out of either inbox filter", async () => {
  const { t, admin } = await withAccount("admin@example.com");
  const real = await t.mutation(api.leads.submit, { ...lead, name: "Browser Test" });
  await t.run(async (ctx) => {
    for (let i = 0; i < 101; i++) {
      await ctx.db.insert("leadSubmissions", { ...lead, name: "Browser Test", email: "lead-" + (1700000000000 + i) + "@example.com", status: "new", internalEmailStatus: "skipped", acknowledgementEmailStatus: "pending", createdAt: Date.now() + i + 1 });
    }
  });
  for (const args of [{}, { status: "new" as const }]) {
    expect((await admin.query(api.leads.list, args)).map((row) => row._id)).toEqual([real]);
  }
});
