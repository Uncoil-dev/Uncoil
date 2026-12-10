// The admin page's tab names and its "Needs you now" list, kept together so every
// warning opens a tab that exists. Pure on purpose, so a test can check it.
export const ADMIN_TABS = ["Today", "People", "Projects", "Money", "Usage", "Leads", "Goals", "Search", "Alerts", "Activity", "Audit"] as const;
export type AdminTab = (typeof ADMIN_TABS)[number];

export type AttentionItem = { kind: string; tone: "warn" | "bad" | "mute"; text: string; tab: AdminTab };

export function attentionItems(counts: { newLeads: number; pastDue: number; activeAlerts: number; failedRuns24h: number; unverifiedSignups7d: number }): AttentionItem[] {
  const items: AttentionItem[] = [];
  if (counts.newLeads) items.push({ kind: "leads", tone: "warn", text: `${counts.newLeads} new lead(s) waiting for a reply`, tab: "Leads" });
  if (counts.pastDue) items.push({ kind: "billing", tone: "bad", text: `${counts.pastDue} project(s) with a failed payment`, tab: "Money" });
  if (counts.activeAlerts) items.push({ kind: "alerts", tone: "warn", text: `${counts.activeAlerts} active alert(s)`, tab: "Alerts" });
  if (counts.failedRuns24h) items.push({ kind: "runs", tone: "warn", text: `${counts.failedRuns24h} failed run(s) in the last day`, tab: "Activity" });
  if (counts.unverifiedSignups7d) items.push({ kind: "users", tone: "mute", text: `${counts.unverifiedSignups7d} new sign-up(s) not verified yet`, tab: "People" });
  return items;
}
