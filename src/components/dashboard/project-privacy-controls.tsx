"use client";

import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { DEFAULT_REDACTION_RULES, type RedactionRule } from "@/lib/redaction";
import { effectiveRetentionDays, planRetentionDays } from "@/lib/retention";
import { validatePrivacySettings } from "@/features/dashboard-workspace/settings-tabs";

const field =
  "w-full border border-[#262C35] bg-[#0B0D10] px-3 py-2 font-mono text-[12px] text-[#E6E9EE] outline-none focus:border-[#F4D44D]";

type PrivacyProject = {
  planTier?: string;
  redactionEnabled?: boolean;
  redactionRules?: string[];
  retentionDays?: number;
};

/** Redaction switch, per-rule toggles and retention days for one project; saves through `projects.updateProject`. */
export function ProjectPrivacyControls({ projectId }: { projectId: string }) {
  const project = useQuery(api.projects.getProjectForAdmin, { projectId: projectId as Id<"projects"> });
  if (project === undefined) return <p className="captured-settings-placeholder">Loading privacy settings…</p>;
  if (project === null) return <p className="captured-settings-placeholder">Only project admins can change privacy settings.</p>;
  return <PrivacyForm projectId={projectId} project={project} />;
}

function PrivacyForm({ projectId, project }: { projectId: string; project: PrivacyProject }) {
  const updateProject = useMutation(api.projects.updateProject);
  const [redactionEnabled, setRedactionEnabled] = useState(project.redactionEnabled !== false);
  const [redactionRules, setRedactionRules] = useState<string[]>(
    project.redactionRules?.length ? project.redactionRules : [...DEFAULT_REDACTION_RULES],
  );
  const [retentionDays, setRetentionDays] = useState(
    String(effectiveRetentionDays(project.planTier, project.retentionDays) ?? 365),
  );
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const planDays = planRetentionDays(project.planTier);

  function edit<T>(setter: (value: T) => void) {
    return (value: T) => {
      setNotice(null);
      setError(null);
      setter(value);
    };
  }
  const changeEnabled = edit(setRedactionEnabled);
  const changeRules = edit(setRedactionRules);
  const changeRetention = edit(setRetentionDays);

  async function save() {
    const parsed = validatePrivacySettings({ redactionEnabled, redactionRules, retentionDays, planTier: project.planTier });
    setNotice(null);
    if (!parsed.ok) {
      setError(parsed.error);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await updateProject({ projectId: projectId as Id<"projects">, ...parsed.value });
      setNotice("Privacy settings saved");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update project");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0 max-w-xl">
          <h2 className="!m-0 font-pixel !text-4xl leading-none tracking-[-0.04em] text-[#E6E9EE]">Privacy</h2>
          <p className="mt-3 text-[13px] leading-5 text-[#8B93A1]">
            Secrets are hidden on our side before anything is saved. Flip a switch to choose what gets hidden.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#E6E9EE]">Hide secrets</span>
          <PrivacySwitch on={redactionEnabled} label="Hide secrets" onChange={changeEnabled} />
        </div>
      </div>
      <RedactionRuleTable enabled={redactionEnabled} rules={redactionRules} onChange={changeRules} />
      <div className="uncoil-settings-panel grid max-w-xs gap-1.5 border border-[#262C35] bg-[#0B0D10] p-4 text-[12px] text-[#E6E9EE]">
        <label htmlFor="retention-days" className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#8B93A1]">Keep traces for (days)</label>
        <span id="retention-help" className="text-[13px] text-[#8B93A1]">
          {planDays === null
            ? "Your plan sets no limit; older data is removed after this many days."
            : `Your plan keeps data for ${planDays} days at most. Older data is removed every day.`}
        </span>
        <input id="retention-days" type="number" min={1} max={planDays ?? 3650} value={retentionDays} onChange={(event) => changeRetention(event.target.value)} aria-describedby="retention-help" className={field} />
      </div>
      <div className="captured-settings-actions">
        <button type="button" disabled={saving} onClick={() => void save()}>{saving ? "Saving…" : "Save changes"}</button>
      </div>
      {notice ? <p role="status">{notice}</p> : null}
      {error ? <p role="alert">{error}</p> : null}
    </div>
  );
}

type RuleRow = { rule: RedactionRule; name: string; example: string; stored: string };

/** One row per server redaction rule: what the agent sends and the exact token stored in its place. */
export const RULE_ROWS: RuleRow[] = [
  { rule: "email", name: "Emails", example: "anna@acme.com", stored: "[REDACTED_EMAIL]" },
  { rule: "phone", name: "Phone numbers", example: "+47 912 34 567", stored: "[REDACTED_PHONE]" },
  { rule: "credit_card", name: "Card numbers", example: "4242 4242 4242 4242", stored: "[REDACTED_CARD]" },
  { rule: "api_key", name: "API keys", example: "sk-live-9f2a7c1d", stored: "[REDACTED_API_KEY]" },
  { rule: "ssn", name: "Social security numbers", example: "010-19-0123", stored: "[REDACTED_SSN]" },
];

/** Toggles one rule in the selected list, keeping the order of the known rules. */
export function toggleRule(selected: string[], rule: string): string[] {
  const next = selected.includes(rule) ? selected.filter((item) => item !== rule) : [...selected, rule];
  return DEFAULT_REDACTION_RULES.filter((item) => next.includes(item));
}

export function PrivacySwitch({ on, label, onChange, disabled }: { on: boolean; label: string; onChange: (next: boolean) => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className={`mt-0! flex h-[22px]! w-[42px] shrink-0 items-center rounded-none! border! p-[2px]! outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F4D44D] disabled:opacity-40 ${on ? "justify-end border-[#F4D44D]! bg-[#F4D44D]!" : "justify-start border-[#6B7380]! bg-[#0B0D10]!"}`}
    >
      <span className={`block size-4 ${on ? "bg-[#0B0D10]" : "bg-[#8B93A1]"}`} />
    </button>
  );
}

export function RedactionRuleTable({ enabled, rules, onChange }: { enabled: boolean; rules: string[]; onChange: (next: string[]) => void }) {
  return (
    <div role="group" aria-label="Redaction rules" className="border border-[#262C35] bg-[#0B0D10]">
      <div className="hidden grid-cols-[56px_minmax(0,1.2fr)_minmax(0,1.4fr)_24px_minmax(0,1.2fr)] gap-3 border-b border-[#262C35] px-4 py-2.5 font-mono text-[10px] uppercase tracking-[0.16em] text-[#6B7380] md:grid">
        <span className="col-span-2">What</span><span>Your agent sends</span><span /><span>We store</span>
      </div>
      {RULE_ROWS.map(({ rule, name, example, stored }) => {
        const on = enabled && rules.includes(rule);
        return (
          <div key={rule} data-rule={rule} className="grid grid-cols-[56px_minmax(0,1fr)] items-center gap-x-3 gap-y-2 border-b border-[#1F242C] px-4 py-3.5 last:border-b-0 md:grid-cols-[56px_minmax(0,1.2fr)_minmax(0,1.4fr)_24px_minmax(0,1.2fr)]">
            <PrivacySwitch on={on} disabled={!enabled} label={`Hide ${name.toLowerCase()}`} onChange={() => onChange(toggleRule(rules, rule))} />
            <span className="text-[14px] text-[#E6E9EE]">{name}</span>
            <span className="col-start-2 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[12px] md:col-start-auto md:contents">
              <span className={`min-w-0 break-words ${on ? "text-[#6B7380] line-through" : "text-[#E6E9EE]"}`}>{example}</span>
              <span aria-hidden className="text-[#6B7380]">→</span>
              <span className={`min-w-0 break-words ${on ? "text-[#F4D44D]" : "text-[#6B7380]"}`}>{on ? stored : "kept as is"}</span>
            </span>
          </div>
        );
      })}
    </div>
  );
}
