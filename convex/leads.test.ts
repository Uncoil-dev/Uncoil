import { convexTest } from "convex-test";
import { expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");
const lead = { name: "Test User", email: "test@example.com", intent: "contact", message: "A useful request", marketingConsent: false, sourcePath: "/contact" };

test("unauthorized users cannot list or mutate leads", async () => {
  const t = convexTest(schema, modules);
  await expect(t.query(api.leads.list, {})).rejects.toThrow("Admin access required");
  const id = await t.mutation(api.leads.submit, lead);
  await expect(t.mutation(api.leads.updateStatus, { leadId: id, status: "contacted" })).rejects.toThrow("Admin access required");
  await expect(t.mutation(api.leads.addNote, { leadId: id, body: "no" })).rejects.toThrow("Admin access required");
});

test("admins can transition, assign, and annotate a lead", async () => {
  process.env.UNCOIL_LIBRARY_ADMIN_EMAILS = "admin@example.com";
  const t = convexTest(schema, modules);
  const id = await t.mutation(api.leads.submit, lead);
  const admin = t.withIdentity({ subject: "admin", email: "admin@example.com" });
  await admin.mutation(api.leads.updateStatus, { leadId: id, status: "qualified", assignedTo: "owner@example.com" });
  await admin.mutation(api.leads.addNote, { leadId: id, body: "Follow up this week" });
  await expect(admin.query(api.leads.list, { status: "qualified" })).resolves.toHaveLength(1);
  await expect(admin.query(api.leads.listNotes, { leadId: id })).resolves.toMatchObject([{ body: "Follow up this week" }]);
});

test("blank notes are rejected and duplicate keys are idempotent", async () => {
  process.env.UNCOIL_LIBRARY_ADMIN_EMAILS = "admin@example.com";
  const t = convexTest(schema, modules);
  const admin = t.withIdentity({ subject: "admin", email: "admin@example.com" });
  const first = await t.mutation(api.leads.submit, { ...lead, dedupeKey: "same-key" });
  await expect(admin.mutation(api.leads.addNote, { leadId: first, body: "   " })).rejects.toThrow("Note must contain");
  const second = await t.mutation(api.leads.submit, { ...lead, dedupeKey: "same-key" });
  expect(second).toBe(first);
});

test("authorized empty lead list is empty", async () => {
  process.env.UNCOIL_LIBRARY_ADMIN_EMAILS = "admin@example.com";
  const t = convexTest(schema, modules);
  const admin = t.withIdentity({ subject: "admin", email: "admin@example.com" });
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
    expect(sent[0]).toMatchObject({ to: ["kb@uncoil.dev"], reply_to: "test@example.com" });
    expect(String(sent[0].text)).toContain("Our agent loops on refunds");
    const stored = await t.run((ctx) => ctx.db.get(id));
    expect(stored?.internalEmailStatus).toBe("sent");
  } finally {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    delete process.env.RESEND_API_KEY;
  }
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
