import { planRetentionDays } from "@/lib/retention";

/** Maps a `?tab=` value to a settings tab name, ignoring case; unknown or missing values open General. */
export function resolveSettingsTab(requested: string | null, tabs: readonly string[]): string {
  const wanted = requested?.trim().toLowerCase();
  return (wanted && tabs.find((tab) => tab.toLowerCase() === wanted)) || "General";
}

/** Address of one settings tab; the old stand-alone pages (billing, API keys) redirect here and keep their query, such as Stripe's checkout=success. */
export function settingsTabHref(projectId: string, tab: string, query: Record<string, string | string[] | undefined>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (key === "tab" || value === undefined) continue;
    for (const one of Array.isArray(value) ? value : [value]) params.append(key, one);
  }
  params.set("tab", tab);
  return `/dashboard/${projectId}/settings?${params.toString()}`;
}

export const SETTINGS_TAB_GROUPS: { label: string; items: string[] }[] = [
  { label: "Project", items: ["General", "Members", "Privacy", "Data"] },
  { label: "Plan", items: ["Billing", "Usage", "Spend alerts"] },
  { label: "Access", items: ["API Keys", "LLM Connections", "Model Definitions", "MCP & CLI"] },
  { label: "Quality", items: ["Scores", "Batch Actions"] },
  { label: "Connect", items: ["Integrations", "Notifications", "Audit log"] },
  { label: "Safety", items: ["Spend guard"] },
];

/**
 * Checks the redaction and retention form; neither window may exceed what the plan keeps.
 * An empty experiments field means keep experiments (sent as null).
 */
export function validatePrivacySettings(values: {
  redactionEnabled: boolean;
  redactionRules: string[];
  retentionDays: string;
  experimentRetentionDays?: string;
  planTier?: string;
}):
  | { ok: true; value: { redactionEnabled: boolean; redactionRules: string[]; retentionDays: number; experimentRetentionDays?: number | null } }
  | { ok: false; error: string } {
  if (values.redactionEnabled && values.redactionRules.length === 0) {
    return { ok: false, error: "Select at least one rule, or turn redaction off" };
  }
  const retentionDays = Number(values.retentionDays);
  const planDays = planRetentionDays(values.planTier);
  if (!Number.isInteger(retentionDays) || retentionDays < 1 || retentionDays > 3650) {
    return { ok: false, error: "Retention must be a whole number of days between 1 and 3650" };
  }
  if (planDays !== null && retentionDays > planDays) {
    return { ok: false, error: `Your plan keeps data for ${planDays} days at most` };
  }
  const value = { redactionEnabled: values.redactionEnabled, redactionRules: values.redactionRules, retentionDays };
  if (values.experimentRetentionDays === undefined) return { ok: true, value };
  const raw = values.experimentRetentionDays.trim();
  if (raw === "") return { ok: true, value: { ...value, experimentRetentionDays: null } };
  const experimentDays = Number(raw);
  if (!Number.isInteger(experimentDays) || experimentDays < 1 || experimentDays > 3650) {
    return { ok: false, error: "Experiment retention must be a whole number of days between 1 and 3650, or empty to keep them" };
  }
  if (planDays !== null && experimentDays > planDays) {
    return { ok: false, error: `Your plan keeps experiments for ${planDays} days at most` };
  }
  return { ok: true, value: { ...value, experimentRetentionDays: experimentDays } };
}
