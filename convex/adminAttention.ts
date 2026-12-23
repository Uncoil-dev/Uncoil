// The admin page's tab names and its "Needs you now" list, kept together so every
// warning opens a tab that exists. Pure on purpose, so a test can check it.
export const ADMIN_TABS = ["Today", "People", "Projects", "Follow up", "Money", "Usage", "Leads", "Goals", "Search", "Alerts", "Activity", "Audit"] as const;
export type AdminTab = (typeof ADMIN_TABS)[number];

export type AttentionItem = { kind: string; tone: "warn" | "bad" | "mute"; text: string; tab: AdminTab };

export function attentionItems(counts: { newLeads: number; pastDue: number; activeAlerts: number; failedRuns24h: number; unverifiedSignups7d: number; stuckCustomers?: number }): AttentionItem[] {
  const items: AttentionItem[] = [];
  if (counts.newLeads) items.push({ kind: "leads", tone: "warn", text: `${counts.newLeads} new lead(s) waiting for a reply`, tab: "Leads" });
  if (counts.pastDue) items.push({ kind: "billing", tone: "bad", text: `${counts.pastDue} project(s) with a failed payment`, tab: "Money" });
  if (counts.activeAlerts) items.push({ kind: "alerts", tone: "warn", text: `${counts.activeAlerts} active alert(s)`, tab: "Alerts" });
  if (counts.failedRuns24h) items.push({ kind: "runs", tone: "warn", text: `${counts.failedRuns24h} failed run(s) in the last day`, tab: "Activity" });
  if (counts.stuckCustomers) items.push({ kind: "stuck", tone: "warn", text: `${counts.stuckCustomers} real customer(s) stuck before their first trace or gone quiet`, tab: "Follow up" });
  if (counts.unverifiedSignups7d) items.push({ kind: "users", tone: "mute", text: `${counts.unverifiedSignups7d} new sign-up(s) not verified yet`, tab: "People" });
  return items;
}

const HOUR = 3600 * 1000;

/**
 * Why someone on the follow-up lists should not get a message, or null when they can. Refusing setup emails comes first.
 * `verified` is undefined when the account is not among the ones the admin page loaded.
 */
export function noContactReason(person: { verified: boolean | undefined; refused: boolean; sendsElsewhere: boolean }): string | null {
  if (person.refused) return "asked for no emails";
  if (person.verified === undefined) return "account not loaded";
  if (!person.verified) return "email not confirmed";
  return person.sendsElsewhere ? "another project works" : null;
}

/** Real customers worth a message. Pure so a test can check the cut-offs: callers pass customers only. */
export function followUpLists(input: {
  now: number;
  users: { id: string; email: string; name: string; verified: boolean; signedUpAt: number; projectCount: number }[];
  projects: { id: string; name: string; owner: string | null; ownerEmail: string | null; hasApiKey: boolean; plan: string; createdAt: number; minutesToFirstTrace: number | null }[];
  latestRunAt: Map<string, string>;
}) {
  const { now, users, projects, latestRunAt } = input;
  const age = (at: number) => now - at;
  return {
    noProject: users.filter((u) => u.verified && u.projectCount === 0 && age(u.signedUpAt) > 24 * HOUR && age(u.signedUpAt) < 30 * 24 * HOUR)
      .map((u) => ({ id: u.id, email: u.email, name: u.name, signedUpAt: u.signedUpAt })),
    noFirstTrace: projects.filter((p) => p.minutesToFirstTrace == null && age(p.createdAt) > HOUR && age(p.createdAt) < 30 * 24 * HOUR)
      .sort((a, b) => b.createdAt - a.createdAt).slice(0, 50)
      .map((p) => ({ id: p.id, name: p.name, owner: p.owner, ownerEmail: p.ownerEmail, hasApiKey: p.hasApiKey, createdAt: p.createdAt })),
    stopped: projects.flatMap((p) => {
      const last = latestRunAt.get(p.id);
      const at = last ? Date.parse(last) : 0;
      return at > 0 && age(at) > 3 * 24 * HOUR && age(at) < 60 * 24 * HOUR ? [{ id: p.id, name: p.name, owner: p.owner, ownerEmail: p.ownerEmail, plan: p.plan, lastDataAt: at }] : [];
    }).sort((a, b) => b.lastDataAt - a.lastDataAt).slice(0, 50),
  };
}
