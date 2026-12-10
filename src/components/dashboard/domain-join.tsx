"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import { Users } from "lucide-react";
import { authClient } from "@/lib/auth-client";
import { api } from "../../../convex/_generated/api";
import { Button, Notice, card, eyebrow } from "./settings-kit";

function problemText(error: unknown, fallback: string) {
  const data = error instanceof ConvexError ? (error.data as { message?: unknown }) : null;
  return typeof data?.message === "string" ? data.message : fallback;
}

/** Admin switch that lets people with a confirmed email on the admin's company domain join the workspace. */
export function DomainJoinSetting({ organizationId }: { organizationId: string }) {
  const current = useQuery(api.domainJoin.getDomainJoin, { organizationId });
  const save = useMutation(api.domainJoin.setDomainJoin);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  if (!current) return null;
  const on = current.enabledDomain !== null;
  const domain = current.enabledDomain ?? current.domain;

  async function toggle() {
    setBusy(true);
    setProblem("");
    try { await save({ organizationId, enabled: !on }); }
    catch (error) { setProblem(problemText(error, "Could not save. Try again.")); }
    finally { setBusy(false); }
  }

  return <section className={`${card} p-6`}>
    <p className={eyebrow}>Join by email domain</p>
    <div className="mt-3 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
      <p className="max-w-xl text-[13px] leading-6 text-[#8B93A1]">
        {domain ? <>Anyone who signs up with a confirmed <strong className="font-mono text-[#E6E9EE]">@{domain}</strong> email can join this workspace as a member, while you have free seats. No invite needed.</> : current.reason}
      </p>
      {domain ? <Button tone={on ? "plain" : "primary"} disabled={busy} onClick={() => void toggle()} aria-pressed={on}>{on ? "Turn off" : `Let @${domain} join`}</Button> : null}
    </div>
    {on ? <p className="mt-3 font-mono text-[10px] uppercase tracking-[0.14em] text-[#F4D44D]">On for @{domain}</p> : null}
    {problem ? <div className="mt-3"><Notice text={problem} bad /></div> : null}
  </section>;
}

/** Offers the workspaces a signed-in person may join because they opened joining to that person's company domain. */
export function DomainJoinOffer() {
  const router = useRouter();
  const joinable = useQuery(api.domainJoin.listJoinable, {});
  const join = useMutation(api.domainJoin.joinByDomain);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState("");
  if (!joinable?.length) return null;

  async function joinWorkspace(organizationId: string) {
    setBusy(organizationId);
    setProblem("");
    try {
      await join({ organizationId });
      await authClient.organization.setActive({ organizationId });
      router.push("/dashboard");
    } catch (error) {
      setProblem(problemText(error, "Could not join. Try again."));
      setBusy(null);
    }
  }

  return <section className={`${card} p-5`} aria-label="Your team is already here">
    <div className="flex items-start gap-3"><Users className="mt-0.5 size-4 shrink-0 text-[#F4D44D]" /><div className="min-w-0 flex-1">
      <p className="font-mono text-[12px] text-[#E6E9EE]">Your team is already on Uncoil</p>
      <ul className="mt-3 grid gap-2">{joinable.map((org) => <li key={org.organizationId} className="flex flex-wrap items-center justify-between gap-3 border border-[#262C35] bg-[#0B0D10] px-3 py-2">
        <span className="font-mono text-[11px] uppercase tracking-widest text-[#E6E9EE]">{org.name}</span>
        {org.full ? <span className="text-[12px] text-[#8B93A1]">No free seats. Ask an admin to make room.</span>
          : <Button tone="primary" disabled={busy !== null} onClick={() => void joinWorkspace(org.organizationId)}>{busy === org.organizationId ? "Joining…" : "Join"}</Button>}
      </li>)}</ul>
      {problem ? <div className="mt-3"><Notice text={problem} bad /></div> : null}
    </div></div>
  </section>;
}
