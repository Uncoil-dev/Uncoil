"use client";

import Link from "next/link";
import { useState } from "react";
import { useMutation } from "convex/react";
import { ExternalLink } from "lucide-react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { RoleNote } from "@/components/dashboard/project-access";
import { VOICE_PLATFORMS, voiceAddress, type VoicePlatform } from "@/lib/voice-setup";

type CopyProps = { done: string | null; failed: string | null; onCopy: (id: string, text: string) => void };
type VoiceSetupProps = CopyProps & {
  projectId: string;
  onKey: (key: string) => void;
  origin: string;
  /** The key made here. The guide keeps it, so going back a step does not lose it. */
  apiKey: string;
  /** Kept by the guide too, so an address copied again still has it. */
  client: string;
  onClient: (client: string) => void;
  platform: VoicePlatform;
  onPlatform: (platform: VoicePlatform) => void;
  /** Undefined while the project is loading. */
  project: { apiKeyScope?: string; mainKeyLastUsedAt?: number | null } | null | undefined;
  /** Undefined until the server has said what this person may do. */
  canAdmin: boolean | undefined;
};

/** Connects a Retell or Vapi agent: makes a key that can only send, and shows the address to paste. */
export function VoiceSetup({ projectId, onKey, ...props }: VoiceSetupProps) {
  const rotate = useMutation(api.projects.rotateApiKey);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  async function makeKey() {
    setBusy(true);
    setError(false);
    try {
      onKey((await rotate({ projectId: projectId as Id<"projects">, scope: "ingest" })).plaintextApiKey);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  return <VoiceSetupView {...props} busy={busy} error={error} onMakeKey={() => void makeKey()} />;
}

const PRIMARY = "inline-flex h-10 items-center gap-2 bg-[#f4d44d] px-5 font-mono text-[11px] uppercase tracking-[0.14em] !text-[#090909] transition-colors hover:bg-[#fff4b5] disabled:opacity-50";
const SECONDARY = "inline-flex h-10 items-center gap-2 border border-[#262C35] px-4 font-mono text-[11px] uppercase tracking-[0.1em] !text-[#E6E9EE] transition-colors hover:border-[#f4d44d] disabled:opacity-50";
const TEXT = "font-sans text-[13px] leading-5 text-[#8B93A1]";

type ViewProps = Omit<VoiceSetupProps, "projectId" | "onKey"> & { busy: boolean; error: boolean; onMakeKey: () => void };

export function VoiceSetupView({ origin, platform, onPlatform, client, onClient, project, canAdmin, apiKey, busy, error, onMakeKey, ...copy }: ViewProps) {
  const picked = VOICE_PLATFORMS.find((item) => item.id === platform) ?? VOICE_PLATFORMS[0];
  const address = voiceAddress(platform, origin, apiKey, client);

  return (
    <div className="max-w-[640px] space-y-5">
      <div role="tablist" aria-label="Voice platform" className="inline-flex gap-1 border border-[#262C35] bg-[#0E1115] p-1">
        {VOICE_PLATFORMS.map((item) => (
          <button key={item.id} type="button" role="tab" aria-selected={platform === item.id} onClick={() => onPlatform(item.id)} className={`h-8 px-5 font-mono text-[11px] uppercase tracking-widest transition-colors ${platform === item.id ? "bg-[#E6E9EE] !text-[#090909]" : "text-[#8B93A1] hover:text-[#E6E9EE]"}`}>{item.label}</button>
        ))}
      </div>

      {apiKey ? (
        <>
          <label className={`block ${TEXT}`}>
            Client name (optional). Calls get it as a tag, so you can filter by client.
            <input value={client} onChange={(event) => onClient(event.target.value)} maxLength={60} placeholder="Fjord Salon" className="mt-2 block h-10 w-full max-w-xs border border-[#262C35] bg-[#0B0D10] px-3 text-[13px] text-[#E6E9EE] placeholder:text-[#6B7380] focus:border-[#f4d44d] focus:outline-none" />
          </label>
          <p className={TEXT}>Does the agent already have a webhook? Don&apos;t replace it{platform === "vapi" ? ", because its tools can stop working" : ", because whatever listens there stops getting calls"}. Pass a copy of each event on instead: <a href={picked.guide} target="_blank" rel="noopener noreferrer" className="underline hover:text-[#f4d44d]">the {picked.label} guide</a> shows how.</p>
          {platform === "retell" ? (
            <ol className={`list-decimal space-y-3 pl-5 ${TEXT}`}>
              <li>Copy this address and save it. The key in it is shown only now.<CopyBox id="voice-address" label="Retell address" text={address} {...copy} /></li>
              <li>In Retell, open the agent, go to Webhook settings and paste it in Agent Level Webhook URL. Leave the call_analyzed event on.</li>
              <li>Make a test call, then press Next.</li>
            </ol>
          ) : (
            <ol className={`list-decimal space-y-3 pl-5 ${TEXT}`}>
              <li>Copy this key and save it. It is shown only now.<CopyBox id="voice-key" label="Vapi key" text={apiKey} {...copy} /></li>
              <li>In Vapi, open Integrations, then Server Configuration, and add a custom credential of the type Bearer Token with the key.</li>
              <li>Open the assistant, go to Advanced, then Webhook Server. Paste this address and pick the credential.<CopyBox id="voice-address" label="Vapi address" text={address} {...copy} /></li>
              <li>Publish the assistant, make a test call, then press Next.</li>
            </ol>
          )}
          {/* A button, because analytics records where links point and this address holds the key. */}
          {platform === "retell" ? <button type="button" onClick={() => window.open(address, "_blank", "noopener,noreferrer")} className={SECONDARY}><ExternalLink className="size-4" aria-hidden="true" /> Test the address</button> : null}
        </>
      ) : canAdmin === false ? <RoleNote need="admin" /> : (
        <MakeKey project={project} ready={Boolean(project) && canAdmin === true} busy={busy} onMakeKey={onMakeKey} />
      )}
      {error ? <p role="alert" className="font-sans text-[13px] text-[#f4d44d]">The key was not made. Your current key still works. Try again.</p> : null}
    </div>
  );
}

/** Making the key replaces the project's own, so someone whose app already sends with that one is offered a new project first. */
function MakeKey({ project, ready, busy, onMakeKey }: { project: VoiceSetupProps["project"]; ready: boolean; busy: boolean; onMakeKey: () => void }) {
  const label = busy ? "Making…" : "Make the address";
  if (project?.apiKeyScope === "ingest") {
    return (
      <div className="space-y-3">
        <p className={TEXT}>This project already has a key that can only send, and it is not shown again. Use the address or key you saved for every client, and change only the name after client=. If you lost it, make a new one. Every agent that uses the old one then stops sending until you update it.</p>
        <button type="button" onClick={onMakeKey} disabled={busy || !ready} className={SECONDARY}>{busy ? "Making…" : "Replace the key"}</button>
      </div>
    );
  }
  if (project?.mainKeyLastUsedAt) {
    return (
      <div className="space-y-3">
        <p className={TEXT}>This project&apos;s key is already in use. A new one replaces it, and whatever sends with the old key stops until you update it. A project of its own for your phone agents is safer.</p>
        <div className="flex flex-wrap gap-2">
          <Link href="/onboarding/project" className={PRIMARY}>New project</Link>
          <button type="button" onClick={onMakeKey} disabled={busy || !ready} className={SECONDARY}>{busy ? "Making…" : "Replace the key here"}</button>
        </div>
      </div>
    );
  }
  return (
    <div className="space-y-3">
      <p className={TEXT}>Uncoil makes a key that can only send calls, never read them. It replaces the project&apos;s key, which has not sent anything yet. If you already put that key somewhere, it stops working there.</p>
      <button type="button" onClick={onMakeKey} disabled={busy || !ready} className={PRIMARY}>{label}</button>
    </div>
  );
}

/** The text can hold a key, so analytics and screen recordings leave the box out. */
function CopyBox({ id, label, text, done, failed, onCopy }: CopyProps & { id: string; label: string; text: string }) {
  return (
    <div data-clarity-mask="true" className="ph-no-capture mt-2 flex items-start justify-between gap-3 border border-[#262C35] bg-[#0B0D10] p-3">
      <code className={`min-w-0 break-all font-mono text-[12px] leading-5 text-[#E6E9EE] ${failed === id ? "select-all" : ""}`}>{text}</code>
      <button type="button" onClick={() => onCopy(id, text)} aria-label={done === id ? `${label} copied` : failed === id ? `Select the ${label} and copy it` : `Copy the ${label}`} className="shrink-0 font-mono text-[10px] uppercase tracking-[0.14em] !text-[#f4d44d] hover:!text-[#fff4b5]">{done === id ? "Copied" : failed === id ? "Select and copy" : "Copy"}</button>
    </div>
  );
}
