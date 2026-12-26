"use client";

import { useMutation, useQuery } from "convex/react";
import Link from "next/link";
import { useState } from "react";

import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { HOSTED_AI, HOSTED_AI_LINE, ownAiLine } from "@/lib/hosted-ai";
import { Button, card, cleanError, eyebrow } from "./settings-kit";

export type HostedAiState = { on: boolean; canChange: boolean; ownCompany: string | null };

function useHostedAi(projectId: string) {
  const id = projectId as Id<"projects">;
  const state = useQuery(api.aiChecks.hostedAi, { projectId: id });
  const save = useMutation(api.aiChecks.setHostedAi);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function change(on: boolean) {
    setBusy(true);
    setError("");
    try { await save({ projectId: id, on, provider: HOSTED_AI.id }); } catch (reason) { setError(cleanError(reason, "That did not save. Try again.")); } finally { setBusy(false); }
  }
  return { state, change, busy, error };
}

/** Says that Uncoil's AI is off, who gets the text once it is on, and lets an owner or admin turn it on. With the project's own key it is one line on where the text goes. */
export function HostedAiNoticeView({ projectId, state, busy = false, error = "", onTurnOn }: { projectId: string; state: HostedAiState; busy?: boolean; error?: string; onTurnOn?: () => void }) {
  if (state.ownCompany) return <p className="text-[11px] leading-5 text-[#8B93A1]">{ownAiLine(state.ownCompany)}</p>;
  if (state.on) return null;
  const settings = `/dashboard/${projectId}/settings/llm-connections`;
  return (
    <div role="group" aria-label="Uncoil's AI is off" className="border border-[#F4D44D]/60 bg-[#1A1708] p-3 text-[12px] leading-5 text-[#E6E9EE]">
      <p className="font-bold">Uncoil&apos;s AI is off for this project.</p>
      <p className="mt-1 text-[#C9CED6]">{HOSTED_AI_LINE}</p>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
        {state.canChange ? <Button tone="primary" disabled={busy} onClick={onTurnOn}>{busy ? "Turning on…" : "Turn on"}</Button> : <span>Ask an owner or admin of this project to turn it on.</span>}
        <Link href={settings} className="text-[11px] underline">Use your own AI key</Link>
      </div>
      {error ? <p role="alert" className="mt-2 text-[#ff9d9d]">{error}</p> : null}
    </div>
  );
}

export function HostedAiNotice({ projectId }: { projectId: string }) {
  const { state, change, busy, error } = useHostedAi(projectId);
  return state ? <HostedAiNoticeView projectId={projectId} state={state} busy={busy} error={error} onTurnOn={() => void change(true)} /> : null;
}

/** The same switch in the project settings, where it can also be turned off again. */
export function HostedAiSettingsView({ state, busy = false, error = "", onChange }: { state: HostedAiState; busy?: boolean; error?: string; onChange?: (on: boolean) => void }) {
  return (
    <section className={`${card} p-6`}>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="max-w-2xl">
          <p className={eyebrow}>Uncoil&apos;s AI · {state.on ? "On" : "Off"}</p>
          <p className="mt-3 text-[13px] leading-6 text-[#E6E9EE]">{state.ownCompany ? ownAiLine(state.ownCompany) : HOSTED_AI_LINE}</p>
          <p className="text-[13px] leading-6 text-[#8B93A1]">{state.ownCompany ? `Uncoil's AI isn't used while you have your own key. This switch counts if you remove it: ${HOSTED_AI_LINE.charAt(0).toLowerCase()}${HOSTED_AI_LINE.slice(1)}` : "While it's off, nothing is sent and AI checks don't run on our key."}</p>
        </div>
        {state.canChange ? <Button tone={state.on || state.ownCompany ? "plain" : "primary"} disabled={busy} onClick={() => onChange?.(!state.on)}>{state.on ? "Turn off" : "Turn on"}</Button> : <p className="text-[12px] text-[#8B93A1]">Only an owner or admin can change this.</p>}
      </div>
      {error ? <p role="alert" className="mt-3 text-[12px] text-[#ff9d9d]">{error}</p> : null}
    </section>
  );
}

export function HostedAiSettings({ projectId }: { projectId: string }) {
  const { state, change, busy, error } = useHostedAi(projectId);
  return state ? <HostedAiSettingsView state={state} busy={busy} error={error} onChange={(on) => void change(on)} /> : null;
}
