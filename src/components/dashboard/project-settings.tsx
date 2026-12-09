"use client";

import { useAction, useMutation, useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { Id } from "../../../convex/_generated/dataModel";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { Button as KitButton, card, label } from "./settings-kit";
import { SharedLinksPanel } from "./shared-links-panel";
import { Skeleton } from "@/components/ui/skeleton";
import { AlertCircle, ArrowRight, Send, Save } from "lucide-react";
import { PageScene } from "@/components/dashboard/page-scenes";
import { captureAnalytics } from "@/lib/analytics";
import { DEFAULT_REDACTION_RULES } from "@/lib/redaction";
import { effectiveRetentionDays, planRetentionDays } from "@/lib/retention";

const fieldClass = "w-full border border-[#262C35] bg-[#0B0D10] px-3 py-2 font-mono text-[12px] normal-case tracking-normal text-[#E6E9EE] outline-none placeholder:text-[#566070] focus:border-[#F4D44D] focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#F4D44D]";

const isPostHogConfigured = Boolean(
  process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN &&
    process.env.NEXT_PUBLIC_POSTHOG_HOST,
);

interface ProjectSettingsProps {
  projectId: string;
}

export function ProjectSettings({ projectId }: ProjectSettingsProps) {
  const project = useQuery(
    api.projects.getProjectById, 
    projectId ? { projectId: projectId as Id<"projects"> } : "skip"
  );

  const updateProject = useMutation(api.projects.updateProject);
  const sendTestAlert = useAction(api.projects.sendTestAlert);

  const [name, setName] = useState("");
  const [clientName, setClientName] = useState("");
  const [reportNotes, setReportNotes] = useState("");
  const [costThreshold, setCostThreshold] = useState("");
  const [maxDuration, setMaxDuration] = useState("");
  const [maxStall, setMaxStall] = useState("");
  const [slackWebhookUrl, setSlackWebhookUrl] = useState("");
  const [teamsWebhookUrl, setTeamsWebhookUrl] = useState("");
  const [redactionEnabled, setRedactionEnabled] = useState(true);
  const [redactionRules, setRedactionRules] = useState<string[]>([...DEFAULT_REDACTION_RULES]);
  const [retentionDays, setRetentionDays] = useState("365");
  const [saving, setSaving] = useState(false);
  const [testingSlack, setTestingSlack] = useState(false);
  const [testingTeams, setTestingTeams] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    if (project) {
      setName(project.name);
      setClientName(project.clientName || "");
      setReportNotes(project.reportNotes || "");
      setCostThreshold(project.costThresholdUsd?.toString() || "1.00");
      setMaxDuration(project.maxDurationSeconds?.toString() || "300");
      setMaxStall(project.maxStallMinutes?.toString() || "5");
      setSlackWebhookUrl(project.slackWebhookUrl || "");
      setTeamsWebhookUrl(project.teamsWebhookUrl || "");
      setRedactionEnabled(project.redactionEnabled !== false);
      setRedactionRules(project.redactionRules?.length ? project.redactionRules : [...DEFAULT_REDACTION_RULES]);
      setRetentionDays(String(effectiveRetentionDays(project.planTier, project.retentionDays) ?? 365));
    }
  }, [project]);
  /* eslint-enable react-hooks/set-state-in-effect */

  if (!projectId) {
    return <div className={`${card} p-6`}><h2 className="font-mono text-xl text-[#E6E9EE]">Project Settings</h2><p className="mt-2 max-w-xl font-sans text-sm leading-6 text-[#8B93A1]">Project settings are shown read-only until a project is selected.</p></div>;
  }

  async function handleSave() {
    if (!projectId) return;
    const parsed = validateSettings({
      name,
      clientName,
      reportNotes,
      costThreshold,
      maxDuration,
      maxStall,
      slackWebhookUrl,
      teamsWebhookUrl,
      redactionEnabled,
      redactionRules,
      retentionDays,
      planTier: project?.planTier,
    });
    if (!parsed.ok) {
      setNotice(null);
      setError(parsed.error);
      return;
    }

    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      await updateProject({
        projectId: projectId as Id<"projects">,
        name: parsed.value.name,
        clientName: parsed.value.clientName ?? "",
        reportNotes: parsed.value.reportNotes ?? "",
        costThresholdUsd: parsed.value.costThresholdUsd,
        maxDurationSeconds: parsed.value.maxDurationSeconds,
        maxStallMinutes: parsed.value.maxStallMinutes,
        slackWebhookUrl: parsed.value.slackWebhookUrl ?? "",
        teamsWebhookUrl: parsed.value.teamsWebhookUrl ?? "",
        redactionEnabled: parsed.value.redactionEnabled,
        redactionRules: parsed.value.redactionRules,
        retentionDays: parsed.value.retentionDays,
      });
      if (isPostHogConfigured) {
        captureAnalytics("project_settings_saved");
      }
      setNotice("Settings saved");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update project");
    } finally {
      setSaving(false);
    }
  }

  async function handleSendTestAlert() {
    if (!projectId) return;
    if (!isValidSlackWebhookUrl(slackWebhookUrl.trim())) {
      setNotice(null);
      setError("Add a valid Slack webhook URL before sending a test alert");
      return;
    }

    setTestingSlack(true);
    setError(null);
    setNotice(null);
    try {
      await sendTestAlert({ projectId: projectId as Id<"projects">, channel: "slack" });
      if (isPostHogConfigured) {
        captureAnalytics("test_alert_sent");
      }
      setNotice("Test alert sent");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to send test alert");
    } finally {
      setTestingSlack(false);
    }
  }

  async function handleSendTeamsTestAlert() {
    if (!projectId) return;
    if (!isValidTeamsWebhookUrl(teamsWebhookUrl.trim())) {
      setNotice(null);
      setError("Add a valid Teams webhook URL before sending a test alert");
      return;
    }

    setTestingTeams(true);
    setError(null);
    setNotice(null);
    try {
      await sendTestAlert({ projectId: projectId as Id<"projects">, channel: "teams" });
      if (isPostHogConfigured) {
        captureAnalytics("test_alert_sent_teams");
      }
      setNotice("Test alert sent");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to send test alert");
    } finally {
      setTestingTeams(false);
    }
  }

  if (project === undefined) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-40 w-full rounded-none bg-[#111418]" />
        <Skeleton className="h-60 w-full rounded-none bg-[#111418]" />
      </div>
    );
  }

  const retentionHint = planRetentionDays(project?.planTier) === null
    ? "Your plan sets no limit; older data is removed after this many days."
    : `Your plan keeps data for ${planRetentionDays(project?.planTier)} days at most. Older data is removed every day.`;

  return (
    <div className="relative max-w-3xl space-y-6 text-[#E6E9EE]">
      <PageScene kind="settings" className="absolute left-full top-0 ml-6 hidden min-[1360px]:block" />
      <section aria-labelledby="settings-general" className={`${card} space-y-5 p-5`}>
        <SectionHeading id="settings-general" title="General settings">Basic project identification and identity.</SectionHeading>
        <div className="grid gap-4">
          <label className={label}>
            Project name
            <input value={name} onChange={(e) => setName(e.target.value)} className={fieldClass} />
          </label>
          <label className={label}>
            Project ID
            <input value={projectId} readOnly className={`${fieldClass} cursor-not-allowed text-[#6B7380]`} />
          </label>
          <div className="grid gap-4 md:grid-cols-2">
            <label className={label}>
              Client / workspace label
              <input value={clientName} onChange={(e) => setClientName(e.target.value)} placeholder="Acme Support Agent" className={fieldClass} />
            </label>
            <label className={label}>
              Report notes
              <input value={reportNotes} onChange={(e) => setReportNotes(e.target.value)} placeholder="Beta weekly reliability report" className={fieldClass} />
            </label>
          </div>
        </div>
      </section>

      <section aria-labelledby="settings-privacy" className={`${card} space-y-5 p-5`}>
        <SectionHeading id="settings-privacy" title="Privacy & retention">Sensitive payloads are scrubbed before they leave the ingest boundary.</SectionHeading>
        <label className="flex items-center gap-3 font-mono text-[11px] uppercase text-[#E6E9EE]">
          <input type="checkbox" checked={redactionEnabled} onChange={(e) => setRedactionEnabled(e.target.checked)} className="size-4 accent-[#F4D44D] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#F4D44D]" />
          Redact sensitive values on ingest
        </label>
        <div className="flex flex-wrap gap-2">
          {DEFAULT_REDACTION_RULES.map((rule) => {
            const selected = redactionRules.includes(rule);
            return (
              <button
                type="button"
                key={rule}
                aria-pressed={selected}
                onClick={() => setRedactionRules((current) => selected ? current.filter((item) => item !== rule) : [...current, rule])}
                className={`border px-3 py-2 font-mono text-[10px] uppercase focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#F4D44D] ${selected ? "border-[#F4D44D] text-[#F4D44D]" : "border-[#262C35] text-[#8B93A1] hover:text-[#E6E9EE]"}`}
              >
                {rule.replace("_", " ")}
              </button>
            );
          })}
        </div>
        <label className={`${label} max-w-xs`}>
          Retention (days)
          <span className="text-[11px] normal-case tracking-normal text-[#8B93A1]">{retentionHint}</span>
          <input type="number" min="1" max={planRetentionDays(project?.planTier) ?? 3650} value={retentionDays} onChange={(e) => setRetentionDays(e.target.value)} className={fieldClass} />
        </label>
        <SharedLinksPanel projectId={projectId} />
      </section>

      <section aria-labelledby="settings-alerts" className={`${card} space-y-5 p-5`}>
        <SectionHeading id="settings-alerts" title="Alert thresholds">Set boundaries for your agent&apos;s resource usage.</SectionHeading>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <label className={label}>
            Cost (USD)
            <input type="number" step="0.01" value={costThreshold} onChange={(e) => setCostThreshold(e.target.value)} className={fieldClass} />
          </label>
          <label className={label}>
            Duration (sec)
            <input type="number" value={maxDuration} onChange={(e) => setMaxDuration(e.target.value)} className={fieldClass} />
          </label>
          <label className={label}>
            Stall (min)
            <input type="number" value={maxStall} onChange={(e) => setMaxStall(e.target.value)} className={fieldClass} />
          </label>
        </div>

        <div className="space-y-2 border-t border-[#1F242C] pt-5">
          <label className={label}>
            Slack webhook URL
            <input value={slackWebhookUrl} onChange={(e) => setSlackWebhookUrl(e.target.value)} placeholder="https://hooks.slack.com/services/..." className={fieldClass} />
          </label>
          <p className="font-mono text-[10px] uppercase text-[#6B7380]">Alerts will be sent to this channel when thresholds are exceeded.</p>
          <KitButton onClick={handleSendTestAlert} disabled={testingSlack || !slackWebhookUrl.trim()} className="mt-1">
            <Send className="size-3" />
            {testingSlack ? "Sending..." : "Send test alert"}
          </KitButton>
        </div>

        <div className="space-y-2 border-t border-[#1F242C] pt-5">
          <label className={label}>
            Teams webhook URL
            <input value={teamsWebhookUrl} onChange={(e) => setTeamsWebhookUrl(e.target.value)} placeholder="https://*.webhook.office.com/webhookb2/..." className={fieldClass} />
          </label>
          <p className="font-mono text-[10px] uppercase text-[#6B7380]">Alerts will be sent to this Microsoft Teams channel when thresholds are exceeded.</p>
          <KitButton onClick={handleSendTeamsTestAlert} disabled={testingTeams || !teamsWebhookUrl.trim()} className="mt-1">
            <Send className="size-3" />
            {testingTeams ? "Sending..." : "Send test alert"}
          </KitButton>
        </div>
      </section>

      <div className="flex items-center justify-between gap-4">
        {error ? (
          <div role="alert" className="flex items-center gap-2 font-mono text-[11px] text-[#FF8A8A]">
            <AlertCircle className="size-3" />
            {error}
          </div>
        ) : notice ? (
          <div role="status" className="font-mono text-[11px] text-[#8B93A1]">{notice}</div>
        ) : <div />}
        <KitButton tone="primary" onClick={handleSave} disabled={saving} className="px-6 py-2.5">
          {saving ? "Saving..." : <><Save className="size-4" /> Save changes</>}
        </KitButton>
      </div>

      <section aria-labelledby="settings-danger" className="mt-10 space-y-4 border border-[#5a2a2a] bg-[#0E1115] p-5">
        <div>
          <h3 id="settings-danger" className="font-mono text-[13px] uppercase tracking-widest text-[#FF6B6B]">Danger zone</h3>
          <p className="mt-1 text-[12px] text-[#8B93A1]">Permanently delete this project and all of its data.</p>
        </div>
        <Link
          href={`/dashboard/${projectId}/manage`}
          className="inline-flex items-center gap-2 border border-[#5a2a2a] px-4 py-2.5 font-mono text-[10px] uppercase tracking-widest text-[#FF8A8A] transition-colors hover:border-[#FF8A8A] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#FF8A8A]"
        >
          Open management
          <ArrowRight className="size-4" />
        </Link>
      </section>
    </div>
  );
}

function SectionHeading({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <header>
      <h3 id={id} className="font-mono text-[13px] uppercase tracking-widest text-[#E6E9EE]">{title}</h3>
      <p className="mt-1 text-[12px] text-[#8B93A1]">{children}</p>
    </header>
  );
}

export function validateSettings(values: {
  name: string;
  clientName: string;
  reportNotes: string;
  costThreshold: string;
  maxDuration: string;
  maxStall: string;
  slackWebhookUrl: string;
  teamsWebhookUrl: string;
  redactionEnabled: boolean;
  redactionRules: string[];
  retentionDays: string;
  planTier?: string;
}):
  | {
      ok: true;
      value: {
        name: string;
        clientName?: string;
        reportNotes?: string;
        costThresholdUsd: number;
        maxDurationSeconds: number;
        maxStallMinutes: number;
        slackWebhookUrl?: string;
        teamsWebhookUrl?: string;
        redactionEnabled: boolean;
        redactionRules: string[];
        retentionDays: number;
      };
    }
  | { ok: false; error: string } {
  const name = values.name.trim();
  const costThresholdUsd = values.costThreshold.trim() === "" ? Number.NaN : Number(values.costThreshold);
  const maxDurationSeconds = Number(values.maxDuration);
  const maxStallMinutes = Number(values.maxStall);
  const slackWebhookUrl = values.slackWebhookUrl.trim();
  const teamsWebhookUrl = values.teamsWebhookUrl.trim();
  const retentionDays = Number(values.retentionDays);

  if (!name) return { ok: false, error: "Project name is required" };
  if (name.length > 100) return { ok: false, error: "Project name must be 100 characters or fewer" };
  if (!Number.isFinite(costThresholdUsd) || costThresholdUsd < 0) {
    return { ok: false, error: "Cost threshold must be a non-negative number" };
  }
  if (!Number.isInteger(maxDurationSeconds) || maxDurationSeconds <= 0) {
    return { ok: false, error: "Duration threshold must be a positive integer" };
  }
  if (!Number.isInteger(maxStallMinutes) || maxStallMinutes <= 0) {
    return { ok: false, error: "Stall threshold must be a positive integer" };
  }
  if (slackWebhookUrl && !isValidSlackWebhookUrl(slackWebhookUrl)) {
    return { ok: false, error: "Slack webhook must be a valid Slack webhook URL" };
  }
  if (teamsWebhookUrl && !isValidTeamsWebhookUrl(teamsWebhookUrl)) {
    return { ok: false, error: "Teams webhook must be a valid Microsoft Teams webhook URL" };
  }
  if (!Number.isInteger(retentionDays) || retentionDays < 1 || retentionDays > 3650) {
    return { ok: false, error: "Retention must be an integer between 1 and 3650 days" };
  }
  const planDays = planRetentionDays(values.planTier);
  if (planDays !== null && retentionDays > planDays) {
    return { ok: false, error: `Your plan keeps data for ${planDays} days at most` };
  }

  return {
    ok: true,
    value: {
      name,
      clientName: values.clientName.trim() || undefined,
      reportNotes: values.reportNotes.trim() || undefined,
      costThresholdUsd,
      maxDurationSeconds,
      maxStallMinutes,
      slackWebhookUrl: slackWebhookUrl || undefined,
      teamsWebhookUrl: teamsWebhookUrl || undefined,
      redactionEnabled: values.redactionEnabled,
      redactionRules: values.redactionRules,
      retentionDays,
    },
  };
}

function isValidSlackWebhookUrl(value: string) {
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      url.hostname === "hooks.slack.com" &&
      url.pathname.startsWith("/services/")
    );
  } catch {
    return false;
  }
}

function isValidTeamsWebhookUrl(value: string) {
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      (url.hostname.endsWith(".webhook.office.com") || url.hostname.endsWith(".logic.azure.com"))
    );
  } catch {
    return false;
  }
}
