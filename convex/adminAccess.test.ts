import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { isAllowedAdminEmail } from "./adminAccess";
import { ADMIN_TABS, attentionItems } from "./adminAttention";

const modules = import.meta.glob("./**/*.ts");

test("only the exact admin list passes the admin rule", () => {
  for (const ok of ["admin@uncoil.dev", "Admin@Uncoil.dev", " admin@uncoil.dev ", "kristoffer.bon@gmail.com", "kristofferbon@gmail.com"]) {
    expect(isAllowedAdminEmail(ok), ok).toBe(true);
  }
  for (const no of [
    "a@uncoil.dev", "kb@uncoil.dev", "support@uncoil.dev", "admin@uncoil.dev.evil.com",
    "someone@gmail.com", "x@uncoil.dev.evil.com", "x@evil-uncoil.dev", "x@sub.uncoil.dev",
    "uncoil.dev@gmail.com", "a@b@uncoil.dev", "kristoffer.bon@gmail.com.evil.com", "kristofferbon@gmail.co",
    "", null, undefined,
  ]) {
    expect(isAllowedAdminEmail(no), String(no)).toBe(false);
  }
});

test("admin data rejects signed-out and non-admin accounts", async () => {
  const t = convexTest(schema, modules);
  await expect(t.query(api.admin.overview, {})).rejects.toThrow("Admin access required");
  const stranger = t.withIdentity({ subject: "u1", email: "stranger@gmail.com" });
  await expect(stranger.query(api.admin.access, {})).resolves.toEqual({ authenticated: true, allowed: false, passed: false });
  await expect(stranger.query(api.admin.overview, {})).rejects.toThrow("Admin access required");
  const lookalike = t.withIdentity({ subject: "u2", email: "me@uncoil.dev.evil.com" });
  await expect(lookalike.query(api.admin.overview, {})).rejects.toThrow("Admin access required");
});

test("every 'Needs you now' warning opens an admin tab that exists", () => {
  const items = attentionItems({ newLeads: 2, pastDue: 1, activeAlerts: 3, failedRuns24h: 4, unverifiedSignups7d: 5 });
  expect(items).toHaveLength(5);
  for (const item of items) expect(ADMIN_TABS, item.kind).toContain(item.tab);
  expect(items.find((i) => i.kind === "billing")?.tab).toBe("Money");
  expect(items.find((i) => i.kind === "users")?.tab).toBe("People");
  expect(attentionItems({ newLeads: 0, pastDue: 0, activeAlerts: 0, failedRuns24h: 0, unverifiedSignups7d: 0 })).toEqual([]);
});
