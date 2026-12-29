"use client";

import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { DEFAULT_REDACTION_RULES, type RedactionRule } from "@/lib/redaction";
import { effectiveRetentionDays, planRetentionDays } from "@/lib/retention";
import { RoleNote } from "./project-access";
import { SettingsBlock, SettingsLoading, SettingsRow, settingsPrimary } from "./settings/settings-ui";
import { HistoryLine } from "./settings/settings-visuals";
import { SharedLinksPanel } from "./shared-links-panel";
import { validatePrivacySettings } from "@/features/dashboard-workspace/settings-tabs";

const field =
  "w-full border border-[#262C35] bg-[#0B0D10] px-3 py-2 font-mono text-[12px] text-[#E6E9EE] outline-none focus:border-[#F4D44D]";

type PrivacyProject = {
  planTier?: string;
  historyPlanTier?: string;
  redactionEnabled?: boolean;
  redactionRules?: string[];
  retentionDays?: number;
  experimentRetentionDays?: number | null;
  retentionLocked?: boolean;
  canLockRetention?: boolean;
};

/**
 * Redaction switch, per-rule toggles, trace and experiment retention and the admin lock for one project,
 * followed by the project's public share links.
 * Saves through `projects.updateProject`; the lock saves at once through `projects.setRetentionLock`.
 */
export function ProjectPrivacyControls({ projectId }: { projectId: string }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-7">
      <AdminPrivacySettings projectId={projectId} />
      {/* Outside the admin-only form: members who are not admins can create and turn off links too. */}
      <div className="border border-[#262C35] bg-[#0E1115] p-4 empty:hidden"><SharedLinksPanel projectId={projectId} /></div>
    </div>
  );
}

function AdminPrivacySettings({ projectId }: { projectId: string }) {
  const project = useQuery(api.projects.getProjectSettings, { projectId: projectId as Id<"projects"> });
  if (project === undefined) return <SettingsLoading />;
  if (project === null) return <RoleNote need="admin" />;
  return <PrivacyForm projectId={projectId} project={project} />;
}

function PrivacyForm({ projectId, project }: { projectId: string; project: PrivacyProject }) {
  const updateProject = useMutation(api.projects.updateProject);
  const setRetentionLock = useMutation(api.projects.setRetentionLock);
  const [redactionEnabled, setRedactionEnabled] = useState(project.redactionEnabled !== false);
  const [redactionRules, setRedactionRules] = useState<string[]>(
    project.redactionRules?.length ? project.redactionRules : [...DEFAULT_REDACTION_RULES],
  );
  const [retentionDays, setRetentionDays] = useState(
    String(effectiveRetentionDays(project.historyPlanTier, project.retentionDays) ?? 365),
  );
  const [experimentDays, setExperimentDays] = useState(project.experimentRetentionDays ? String(project.experimentRetentionDays) : "");
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const planDays = planRetentionDays(project.historyPlanTier);
  // Locked windows are read-only for anyone who is not an organization admin, and are left out of their saves.
  const readOnly = project.retentionLocked === true && !project.canLockRetention;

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
  const changeExperiments = edit(setExperimentDays);

  async function toggleLock(next: boolean) {
    setNotice(null);
    setError(null);
    try {
      await setRetentionLock({ projectId: projectId as Id<"projects">, locked: next });
      setNotice(next ? "Retention locked" : "Retention unlocked");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to change the lock");
    }
  }

  async function save() {
    const parsed = validatePrivacySettings({ redactionEnabled, redactionRules, retentionDays, experimentRetentionDays: experimentDays, planTier: project.historyPlanTier });
    setNotice(null);
    if (!parsed.ok) {
      setError(parsed.error);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const { retentionDays: traceDays, experimentRetentionDays, ...rest } = parsed.value;
      await updateProject({ projectId: projectId as Id<"projects">, ...rest, ...(readOnly ? {} : { retentionDays: traceDays, experimentRetentionDays }) });
      setNotice("Privacy settings saved");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update project");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-7">
      <SettingsBlock title="Hide secrets">
        <SettingsRow
          name="Hide these before saving"
          text="They are hidden in inputs and outputs before we save them. In error texts, only API keys and passwords are."
        >
          <PrivacySwitch on={redactionEnabled} label="Hide secrets" onChange={changeEnabled} />
        </SettingsRow>
        <RedactionRuleTable enabled={redactionEnabled} rules={redactionRules} onChange={changeRules} />
      </SettingsBlock>
      <SettingsBlock title="How long we keep it">
      <RetentionPanel
        planDays={planDays}
        held={project.historyPlanTier !== project.planTier}
        traceDays={retentionDays}
        experimentDays={experimentDays}
        locked={project.retentionLocked === true}
        canLock={project.canLockRetention === true}
        onTraceDays={changeRetention}
        onExperimentDays={changeExperiments}
        onLock={(next) => void toggleLock(next)}
      />
      </SettingsBlock>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" disabled={saving} onClick={() => void save()} className={settingsPrimary}>{saving ? "Saving…" : "Save changes"}</button>
        {notice ? <p role="status" className="text-[13px] text-[#8B93A1]">{notice}</p> : null}
        {error ? <p role="alert" className="text-[13px] text-[#FF8A8A]">{error}</p> : null}
        {!notice && !error ? <p className="text-[13px] text-[#8B93A1]">Nothing above changes until you save.</p> : null}
      </div>
    </div>
  );
}

const label = "text-[12px] text-[#8B93A1]";

/** Two retention windows side by side and the admin lock. Inputs turn read-only when locked for this person. */
export function RetentionPanel(props: {
  planDays: number | null;
  /** The plan dropped, and its earlier, longer history is kept for now. */
  held?: boolean;
  traceDays: string;
  experimentDays: string;
  locked: boolean;
  canLock: boolean;
  onTraceDays: (value: string) => void;
  onExperimentDays: (value: string) => void;
  onLock: (next: boolean) => void;
}) {
  const { planDays, locked, canLock } = props;
  const readOnly = locked && !canLock;
  return (
    <div className="grid gap-4 p-4 text-[12px] text-[#E6E9EE]">
      <p id="retention-help" className="text-[13px] text-[#8B93A1]">
        {props.held
          ? "Your plan dropped, so this project keeps its earlier plan's history for a while. A lower number here deletes older data the next night, and it cannot be brought back."
          : planDays === null
          ? "Your plan sets no limit. Anything older than these windows is deleted every day and cannot be brought back."
          : `Your plan keeps data for ${planDays} days at most. Anything older is deleted every day and cannot be brought back.`}
      </p>
      <HistoryLine planDays={planDays} rows={[{ name: "Traces", days: Number(props.traceDays) || 0 }, { name: "Experiments", days: props.experimentDays.trim() ? Number(props.experimentDays) || 0 : null }]} />
      <div className="grid max-w-md gap-4 sm:grid-cols-2">
        <label className="grid gap-1.5">
          <span className={label}>Keep traces for (days)</span>
          <input id="retention-days" type="number" min={1} max={planDays ?? 3650} value={props.traceDays} disabled={readOnly} onChange={(event) => props.onTraceDays(event.target.value)} aria-describedby="retention-help" className={`${field} disabled:opacity-50`} />
        </label>
        <label className="grid gap-1.5">
          <span className={label}>Keep experiments for (days)</span>
          <input id="experiment-retention-days" type="number" min={1} max={planDays ?? 3650} placeholder="Keep all" value={props.experimentDays} disabled={readOnly} onChange={(event) => props.onExperimentDays(event.target.value)} aria-describedby="retention-help" className={`${field} disabled:opacity-50`} />
        </label>
      </div>
      <p className="text-[13px] text-[#8B93A1]">Leave experiments empty to keep them all. Runs you keep stay for their own 90 days.</p>
      <div className="flex items-center gap-3 border-t border-[#1F242C] pt-4">
        <PrivacySwitch on={locked} disabled={!canLock} label="Lock retention" onChange={props.onLock} />
        <span className="text-[13px]">
          {readOnly ? "Locked by an organization admin. Only they can change these windows." : "Lock retention so only organization admins can change it."}
        </span>
      </div>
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
    <div role="group" aria-label="Redaction rules">
      <div className="hidden grid-cols-[56px_minmax(0,1.2fr)_minmax(0,1.4fr)_24px_minmax(0,1.2fr)] gap-3 border-b border-[#1F242C] px-4 py-2 text-[12px] text-[#8B93A1] md:grid">
        <span className="col-span-2">What</span><span>Your agent sends</span><span /><span>We store</span>
      </div>
      {RULE_ROWS.map(({ rule, name, example, stored }) => {
        const on = enabled && rules.includes(rule);
        return (
          <div key={rule} data-rule={rule} className="grid grid-cols-[56px_minmax(0,1fr)] items-center gap-x-3 gap-y-2 border-b border-[#1F242C] px-4 py-2.5 last:border-b-0 md:grid-cols-[56px_minmax(0,1.2fr)_minmax(0,1.4fr)_24px_minmax(0,1.2fr)]">
            <PrivacySwitch on={on} disabled={!enabled} label={`Hide ${name.toLowerCase()}`} onChange={() => onChange(toggleRule(rules, rule))} />
            <span className="text-[13px] text-[#E6E9EE]">{name}</span>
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
