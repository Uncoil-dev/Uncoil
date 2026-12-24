"use client";

import Link from "next/link";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";

const eyebrow = "font-mono text-[10px] uppercase tracking-[0.16em] text-[#8B93A1]";
const actionLink = "mt-5 inline-block border border-[#262C35] px-3 py-2 font-mono text-[10px] uppercase tracking-[0.16em] !text-[#E6E9EE] no-underline hover:border-[#F4D44D]";

export type EmailPrefs = { operational: boolean; product: boolean };
export type EmailKey = keyof EmailPrefs;

/** Preferences after flipping one switch; the other switch keeps its value. */
export function toggledPrefs(value: EmailPrefs, key: EmailKey): EmailPrefs {
  return { ...value, [key]: !value[key] };
}

/** Square on/off switch: yellow when on. */
export function Switch({ on, label, onToggle }: { on: boolean; label: string; onToggle: () => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={onToggle}
      className={`!relative !h-6 !w-11 shrink-0 !rounded-none border ${on ? "!border-[#F4D44D] !bg-[#F4D44D]" : "!border-[#262C35] !bg-[#111418]"} focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E6E9EE]`}
    >
      <span className={`absolute top-0.5 size-4 ${on ? "left-[22px] bg-[#0B0D10]" : "left-0.5 bg-[#6B7380]"}`} />
    </button>
  );
}

/** `address` is the masked form of where the alerts go. */
export type Destination = { name: string; connected: boolean; address?: string | null };

export function NotificationsView({ projectId, destinations, prefs, onChange }: { projectId: string; destinations: Destination[]; prefs: EmailPrefs; onChange: (next: EmailPrefs) => void }) {
  const emails: { key: EmailKey; title: string; text: string }[] = [
    { key: "operational", title: "Setup help", text: "Welcome, setup, first-trace and important account messages. This includes the email you get when the Free daily limit stops new data." },
    { key: "product", title: "Product updates", text: "Occasional feature and release notes." },
  ];
  return (
    <div className="grid gap-8">
      <header>
        <p className={eyebrow}>Notifications</p>
        <h2 className="!mt-3 !font-pixel !text-4xl !leading-none tracking-[-0.05em] text-[#E6E9EE]">Where your alerts go</h2>
        <p className="mt-3 max-w-xl text-[14px] leading-6 text-[#8B93A1]">Pick the channels that hear about problems in this project, and which emails reach you.</p>
      </header>

      <div role="group" aria-label="Alert destinations">
        <div className="grid gap-4 md:grid-cols-3">
          {destinations.map((d) => (
            <div key={d.name} className="border border-[#262C35] bg-[#0E1115] p-5">
              <p className="font-mono text-sm text-[#E6E9EE]">{d.name}</p>
              <p className="mt-3 flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.16em] text-[#8B93A1]">
                {d.connected ? <span aria-hidden className="size-2 bg-[#5BE3A0]" /> : null}
                {d.connected ? "Connected" : "Not connected"}
              </p>
              {d.address ? <p className="mt-2 break-all font-mono text-[11px] text-[#8B93A1]">{d.address}</p> : null}
              <Link href={`/dashboard/${projectId}/settings?tab=Integrations`} className={actionLink}>{d.connected ? "Test" : "Connect"} →</Link>
            </div>
          ))}
        </div>
        <p className="mt-4 text-[13px] text-[#8B93A1]">
          What counts as a problem is set in your{" "}
          <Link href={`/dashboard/${projectId}/alerts`} className="!text-[#E6E9EE] underline underline-offset-4 hover:!text-[#F4D44D]">alert rules</Link>.
        </p>
      </div>

      <div role="group" aria-label="Email preferences">
        <p className={eyebrow}>Your emails</p>
        <ul className="mt-4 divide-y divide-[#1F242C] border border-[#262C35] bg-[#0E1115]">
          {emails.map((row) => (
            <li key={row.key} className="flex items-center justify-between gap-4 px-5 py-4">
              <span>
                <span className="block font-mono text-sm text-[#E6E9EE]">{row.title}</span>
                <span className="block text-[13px] text-[#8B93A1]">{row.text}</span>
              </span>
              <Switch on={prefs[row.key]} label={row.title} onToggle={() => onChange(toggledPrefs(prefs, row.key))} />
            </li>
          ))}
        </ul>
        <p className="mt-3 text-xs text-[#8B93A1]">These follow your account, not just this project.</p>
      </div>
    </div>
  );
}

/** Where alerts for this project go, and which emails you get. */
export function ProjectNotifications({ projectId }: { projectId: string }) {
  const project = useQuery(api.projects.getProjectById, { projectId: projectId as Id<"projects"> });
  const prefs = useQuery(api.notificationPreferences.get, {});
  const savePrefs = useMutation(api.notificationPreferences.set);
  if (!project) return <div className="border border-[#262C35] bg-[#0E1115] p-5 font-mono text-[10px] uppercase tracking-[0.16em] text-[#8B93A1]">Loading notifications…</div>;

  const value = { operational: prefs?.operational ?? true, product: prefs?.product ?? false };
  const destinations = [
    { name: "Slack", connected: Boolean(project.slackWebhookUrl), address: project.slackWebhookUrl },
    { name: "Microsoft Teams", connected: Boolean(project.teamsWebhookUrl), address: project.teamsWebhookUrl },
    { name: "Discord", connected: project.hasDiscordWebhook },
  ];
  return <NotificationsView projectId={projectId} destinations={destinations} prefs={value} onChange={(next) => void savePrefs(next)} />;
}
