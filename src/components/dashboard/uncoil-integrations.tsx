"use client";

import { useAction, useMutation, useQuery } from "convex/react";
import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "../../../convex/_generated/api";
import { Id } from "../../../convex/_generated/dataModel";
import { RoleNote, useProjectAccess } from "@/components/dashboard/project-access";
import { SettingsBlock, SettingsLoading, SettingsRow, settingsButton, settingsPrimary } from "@/components/dashboard/settings/settings-ui";
import { HIDDEN } from "@/lib/mask-address";
import { WebhookField, webhookUpdate, type WebhookChange } from "./webhook-field";

export function UncoilIntegrations({ projectId }: { projectId: string }) {
  const project = useQuery(api.projects.getProjectById, { projectId: projectId as Id<"projects"> });
  const updateProject = useMutation(api.projects.updateProject);
  const sendTestAlert = useAction(api.projects.sendTestAlert);
  const { canAdmin, known } = useProjectAccess(projectId);
  const [slack, setSlack] = useState<WebhookChange>();
  const [teams, setTeams] = useState<WebhookChange>();
  const [discord, setDiscord] = useState<WebhookChange>();
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);

  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => { if (project) { setSlack(undefined); setTeams(undefined); setDiscord(undefined); } }, [project]);
  /* eslint-enable react-hooks/set-state-in-effect */

  async function save() {
    setSaving(true); setNotice("");
    try { await updateProject({ projectId: projectId as Id<"projects">, ...webhookUpdate("slackWebhookUrl", slack), ...webhookUpdate("teamsWebhookUrl", teams), ...webhookUpdate("discordWebhookUrl", discord) }); setNotice("Integration settings saved."); } catch (error) { setNotice(error instanceof Error ? error.message : "Could not save integration settings."); } finally { setSaving(false); }
  }

  async function test(channel: "slack" | "teams" | "discord") {
    setNotice("");
    try { await sendTestAlert({ projectId: projectId as Id<"projects">, channel }); setNotice(`${channel === "slack" ? "Slack" : channel === "teams" ? "Teams" : "Discord"} test alert sent.`); } catch (error) { setNotice(error instanceof Error ? error.message : "Test alert failed."); }
  }

  if (!project) return <SettingsLoading />;
  const places = [
    { name: "Slack", saved: project.slackWebhookUrl, change: slack, onChange: setSlack, placeholder: "https://hooks.slack.com/services/...", channel: "slack" },
    { name: "Microsoft Teams", saved: project.teamsWebhookUrl, change: teams, onChange: setTeams, placeholder: "https://*.webhook.office.com/...", channel: "teams" },
    { name: "Discord", saved: project.hasDiscordWebhook ? `https://discord.com/${HIDDEN}` : null, change: discord, onChange: setDiscord, placeholder: "https://discord.com/api/webhooks/...", channel: "discord" },
  ] as const;
  const changed = [slack, teams, discord].some((change) => change !== undefined);
  return (
    <SettingsBlock
      title="Send alerts to"
      text="What sets off an alert is up to your alert rules."
      action={<Link href={`/dashboard/${projectId}/alerts`} className={settingsButton}>Open alert rules</Link>}
    >
      {places.map(({ name, saved, change, onChange, placeholder, channel }) => {
        const state = <span className="flex items-center gap-2 text-[12.5px] text-[#8B93A1]">{saved ? <span aria-hidden className="size-2 bg-[#5BE3A0]" /> : null}{saved ? "Connected" : "Not connected"}</span>;
        if (!canAdmin) return <SettingsRow key={name} name={name}>{state}</SettingsRow>;
        return (
          <details key={name} className="group">
            <summary className="flex min-h-[46px] cursor-pointer list-none items-center justify-between gap-4 px-4 text-[13px] text-[#E6E9EE] outline-none focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#F4D44D] [&::-webkit-details-marker]:hidden">
              {name}
              <span className="flex items-center gap-3">{state}<ChevronDown aria-hidden className="size-4 text-[#8B93A1] group-open:rotate-180" /></span>
            </summary>
            <div className="px-4 pb-4"><WebhookField name={name} saved={saved ?? null} change={change} onChange={onChange} placeholder={placeholder} onTest={() => void test(channel)} /></div>
          </details>
        );
      })}
      {canAdmin ? (
        <div className="flex flex-wrap items-center gap-3 px-4 py-2.5">
          <button type="button" onClick={() => void save()} disabled={saving || !changed} className={settingsPrimary}>{saving ? "Saving…" : "Save integrations"}</button>
          {notice ? <span className="text-[13px] text-[#8B93A1]" role="status">{notice}</span> : null}
        </div>
      ) : known ? <div className="px-4 py-3"><RoleNote need="admin" /></div> : null}
    </SettingsBlock>
  );
}
