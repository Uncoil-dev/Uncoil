"use client";

import { useMutation, useQuery } from "convex/react";
import Link from "next/link";
import { useRef, useState, type RefObject } from "react";

import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { useHostedAiWorks } from "@/hooks/use-hosted-ai";
import { AI_NOT_ANSWERING, HOSTED_AI, HOSTED_AI_ASK, HOSTED_AI_KEEPS, HOSTED_AI_LINE, JUDGES_NOT_ANSWERING, ownAiLine } from "@/lib/hosted-ai";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Button, card, cleanError, eyebrow } from "./settings-kit";

export type HostedAiState = { on: boolean; canChange: boolean; ownCompany: string | null };

/** Whether Uncoil's AI is on in a project, who may change it, and the company behind the project's own key. Undefined while loading or without a project. */
export function useHostedAiState(projectId: string | null): HostedAiState | null | undefined {
  return useQuery(api.aiChecks.hostedAi, projectId ? { projectId: projectId as Id<"projects"> } : "skip");
}

function useHostedAi(projectId: string) {
  const id = projectId as Id<"projects">;
  const state = useHostedAiState(projectId);
  const save = useMutation(api.aiChecks.setHostedAi);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function change(on: boolean) {
    setBusy(true);
    setError("");
    try {
      await save({ projectId: id, on, provider: HOSTED_AI.id });
      return true;
    } catch (reason) {
      setError(cleanError(reason, "That did not save. Try again."));
      return false;
    } finally { setBusy(false); }
  }
  return { state, change, busy, error };
}

const ASK_TITLE = "Turn on AI for this project?";
const link = "text-[11px] underline";

/** One line that says Uncoil's AI is off. `onTurnOn` opens the question. While Uncoil's AI gives no answers (`works` false) there is nothing to turn on, so it points to an own key. */
export function HostedAiNoticeView({ projectId, state, works = true, judges = false, onTurnOn }: { projectId: string; state: HostedAiState; works?: boolean; judges?: boolean; onTurnOn?: () => void }) {
  if (state.ownCompany) return <p className="text-[11px] leading-5 text-[#8B93A1]">{ownAiLine(state.ownCompany)}</p>;
  if (state.on && works) return null;
  const settings = `/dashboard/${projectId}/settings/llm-connections`;
  return (
    <div role="group" aria-label={works ? "Uncoil's AI is off" : "Uncoil's AI is not available"} className="border border-[#F4D44D]/60 bg-[#1A1708] px-3 py-1.5 text-[11px] leading-5 text-[#E6E9EE]">
      {works ? (
        <div className="flex flex-wrap items-center gap-x-2.5">
          <span>{state.canChange ? "AI is off here." : "AI is off here. An owner or admin can turn it on."}</span>
          <Link href={settings} className={link}>Use your own key</Link>
          {state.canChange ? <Button tone="primary" className="ml-auto !px-2 !py-1" onClick={onTurnOn}>Turn on</Button> : null}
        </div>
      ) : <p>{judges ? JUDGES_NOT_ANSWERING : AI_NOT_ANSWERING} <Link href={settings} className={link}>Set it up</Link></p>}
    </div>
  );
}

/** `judges` asks about the AI that grades, which can be down while chats still answer. A page with its own question passes `onTurnOn`. */
export function HostedAiNotice({ projectId, judges = false, onTurnOn }: { projectId: string; judges?: boolean; onTurnOn?: () => void }) {
  const state = useHostedAiState(projectId);
  const works = useHostedAiWorks(projectId);
  const [asking, setAsking] = useState(false);
  if (!state || !(works || state.ownCompany)) return null;
  return (
    <>
      <HostedAiNoticeView projectId={projectId} state={state} works={judges ? works?.judges : works?.chat} judges={judges} onTurnOn={onTurnOn ?? (() => setAsking(true))} />
      {asking ? <HostedAiDialog projectId={projectId} onCancel={() => setAsking(false)} onDone={() => setAsking(false)} /> : null}
    </>
  );
}

/** The question itself: who gets the text, what they do with it, and the choice. */
export function HostedAiQuestion({ canChange, busy = false, error = "", cancelRef, onCancel, onTurnOn }: { canChange: boolean; busy?: boolean; cancelRef?: RefObject<HTMLButtonElement | null>; error?: string; onCancel?: () => void; onTurnOn?: () => void }) {
  return (
    <>
      <h2 className="border-b border-[#1F242C] px-5 py-4 pr-12 text-[16px] font-medium">{ASK_TITLE}</h2>
      <div className="grid gap-3 px-5 py-4 text-[13px] leading-6 text-[#C9CED6]">
        <p>{HOSTED_AI_ASK} <Link href="/docs/plans-and-limits#turning-uncoils-ai-on" target="_blank" className="underline">Learn more</Link></p>
        <p className="border border-[#F4D44D]/40 bg-[#1A1708] px-3 py-2 text-[#E6E9EE]">{HOSTED_AI_KEEPS}</p>
        {canChange ? null : <p>Only an owner or admin of this project can turn it on.</p>}
        {error ? <p role="alert" className="text-[#ff9d9d]">{error}</p> : null}
      </div>
      <div className="flex justify-end gap-2 border-t border-[#1F242C] px-5 py-4">
        <Button ref={cancelRef} onClick={onCancel} disabled={busy}>{canChange ? "Cancel" : "Close"}</Button>
        {canChange ? <Button tone="primary" onClick={onTurnOn} disabled={busy}>{busy ? "Turning on…" : "Turn on"}</Button> : null}
      </div>
    </>
  );
}

/** Asks before Uncoil's AI is used for the first time in a project. `onDone` runs once it is on. */
export function HostedAiDialog({ projectId, onCancel, onDone }: { projectId: string; onCancel: () => void; onDone: () => void }) {
  const { state, change, busy, error } = useHostedAi(projectId);
  // Starts on Cancel, so a second Enter after a question can't turn anything on.
  const cancel = useRef<HTMLButtonElement>(null);
  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busy) onCancel(); }}>
      <DialogContent aria-label={ASK_TITLE} initialFocus={cancel} className="gap-0 border-[#262C35] bg-[#0B0D10] p-0 text-[#E6E9EE] sm:max-w-md [&_[data-slot=dialog-close]]:text-[#8B93A1]">
        <HostedAiQuestion canChange={state?.canChange ?? false} busy={busy} error={error} cancelRef={cancel} onCancel={onCancel} onTurnOn={() => void change(true).then((saved) => { if (saved) onDone(); })} />
      </DialogContent>
    </Dialog>
  );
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
