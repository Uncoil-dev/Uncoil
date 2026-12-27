"use client";

import { useMutation, useQuery } from "convex/react";
import Link from "next/link";
import { useState } from "react";

import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { useHostedAiWorks } from "@/hooks/use-hosted-ai";
import { AI_NOT_ANSWERING, HOSTED_AI, HOSTED_AI_LINE, HOSTED_AI_SHORT, JUDGES_NOT_ANSWERING, ownAiLine } from "@/lib/hosted-ai";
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

const link = "text-[11px] underline";

/**
 * One line that says Uncoil's AI is off and who gets the text, with the rest behind Details, and lets an owner or admin turn it on.
 * With the project's own key it says where the text goes. While Uncoil's AI gives no answers (`works` false) there is nothing to turn on, so it points to an own key.
 */
export function HostedAiNoticeView({ projectId, state, works = true, judges = false, busy = false, error = "", onTurnOn }: { projectId: string; state: HostedAiState; works?: boolean; judges?: boolean; busy?: boolean; error?: string; onTurnOn?: () => void }) {
  if (state.ownCompany) return <p className="text-[11px] leading-5 text-[#8B93A1]">{ownAiLine(state.ownCompany)}</p>;
  if (state.on && works) return null;
  const settings = `/dashboard/${projectId}/settings/llm-connections`;
  return (
    <div role="group" aria-label={works ? "Uncoil's AI is off" : "Uncoil's AI is not available"} className="border border-[#F4D44D]/60 bg-[#1A1708] px-3 py-1.5 text-[11px] leading-5 text-[#E6E9EE]">
      {works ? (
        <details className="group">
          <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-2.5 [&::-webkit-details-marker]:hidden">
            <span>{HOSTED_AI_SHORT}</span>
            <span className={link}>Details</span>
            {state.canChange ? <Button tone="primary" className="ml-auto !px-2 !py-1" disabled={busy} onClick={(event) => { event.preventDefault(); onTurnOn?.(); }}>{busy ? "Turning on…" : "Turn on"}</Button> : null}
          </summary>
          <p className="mt-1.5 text-[#C9CED6]">{HOSTED_AI_LINE}{state.canChange ? "" : " Ask an owner or admin of this project to turn it on."}</p>
          <p className="mt-1"><Link href={settings} className={link}>Use your own AI key</Link></p>
        </details>
      ) : <p>{judges ? JUDGES_NOT_ANSWERING : AI_NOT_ANSWERING} <Link href={settings} className={link}>Set it up</Link></p>}
      {error ? <p role="alert" className="mt-1 text-[#ff9d9d]">{error}</p> : null}
    </div>
  );
}

/** `judges` asks about the AI that grades, which can be down while chats still answer. */
export function HostedAiNotice({ projectId, judges = false }: { projectId: string; judges?: boolean }) {
  const { state, change, busy, error } = useHostedAi(projectId);
  const works = useHostedAiWorks(projectId);
  return state && (works || state.ownCompany) ? <HostedAiNoticeView projectId={projectId} state={state} works={judges ? works?.judges : works?.chat} judges={judges} busy={busy} error={error} onTurnOn={() => void change(true)} /> : null;
}

/** The same switch in the project settings, where it can also be turned off again. */
export function HostedAiSettingsView({ state, works = true, busy = false, error = "", onChange }: { state: HostedAiState; works?: boolean; busy?: boolean; error?: string; onChange?: (on: boolean) => void }) {
  return (
    <section className={`${card} p-6`}>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="max-w-2xl">
          <p className={eyebrow}>Uncoil&apos;s AI · {state.on ? "On" : "Off"}</p>
          <p className="mt-3 text-[13px] leading-6 text-[#E6E9EE]">{state.ownCompany ? ownAiLine(state.ownCompany) : HOSTED_AI_LINE}</p>
          <p className="text-[13px] leading-6 text-[#8B93A1]">{state.ownCompany ? `Uncoil's AI isn't used while you have your own key. This switch counts if you remove it: ${HOSTED_AI_LINE.charAt(0).toLowerCase()}${HOSTED_AI_LINE.slice(1)}` : "While it's off, nothing is sent and AI checks don't run on our key."}</p>
          {works || state.ownCompany ? null : <p className="mt-1 text-[13px] leading-6 text-[#F4D44D]">{AI_NOT_ANSWERING}</p>}
        </div>
        {!works && !state.on ? null : state.canChange ? <Button tone={state.on || state.ownCompany ? "plain" : "primary"} disabled={busy} onClick={() => onChange?.(!state.on)}>{state.on ? "Turn off" : "Turn on"}</Button> : <p className="text-[12px] text-[#8B93A1]">Only an owner or admin can change this.</p>}
      </div>
      {error ? <p role="alert" className="mt-3 text-[12px] text-[#ff9d9d]">{error}</p> : null}
    </section>
  );
}

export function HostedAiSettings({ projectId }: { projectId: string }) {
  const { state, change, busy, error } = useHostedAi(projectId);
  const works = useHostedAiWorks(projectId);
  return state && works ? <HostedAiSettingsView state={state} works={works.chat || works.judges} busy={busy} error={error} onChange={(on) => void change(on)} /> : null;
}
