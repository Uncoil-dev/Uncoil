"use client";

import Link from "next/link";
import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { RoleNote, useProjectAccess } from "@/components/dashboard/project-access";
import { Switch } from "@/components/dashboard/project-notifications";

const eyebrow = "font-mono text-[10px] uppercase tracking-[0.16em] text-[#8B93A1]";
const box = "border border-[#262C35] bg-[#0E1115] p-5";
const button = "!m-0 border !border-[#262C35] !bg-transparent px-3 py-2 font-mono text-[10px] uppercase tracking-[0.16em] !text-[#E6E9EE] hover:!border-[#F4D44D] disabled:opacity-40";

/** Settings > Spend guard: stop every agent in the project, cap what one run may cost, and lift halts. */
export function SpendGuardSettings({ projectId }: { projectId: string }) {
  const id = projectId as Id<"projects">;
  const state = useQuery(api.guardHalts.forProject, { projectId: id });
  const stop = useMutation(api.guardHalts.stopProject);
  const clear = useMutation(api.guardHalts.clearHalt);
  const setCap = useMutation(api.guardHalts.setProjectCap);
  const { canChange, known } = useProjectAccess(projectId);
  const [cap, setCapText] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  if (!state) return <div className={`${box} ${eyebrow}`}>Loading spend guard…</div>;

  const stopped = state.halts.some((halt) => halt.scope === "project");
  const others = state.halts.filter((halt) => halt.scope !== "project");
  const capText = cap ?? (state.maxCostUsd === null ? "" : String(state.maxCostUsd));
  const upgrade = <>Turning things on is part of Pro and Team. <Link href={`/dashboard/${projectId}/settings?tab=Billing`} className="!text-[#E6E9EE] underline underline-offset-4">See plans</Link>.</>;

  /** Runs a change and says how it went; true only when it was saved. */
  async function run(action: () => Promise<unknown>, done: string) {
    try {
      const result = await action();
      const refused = Boolean(result && typeof result === "object" && "upgradeRequired" in result);
      setNotice(refused ? "upgrade" : done);
      return !refused;
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not save");
      return false;
    }
  }
  async function saveCap() {
    const text = capText.trim();
    const value = text === "" ? null : Number(text);
    if (value !== null && !(Number.isFinite(value) && value > 0)) return setNotice("Type a dollar amount above 0, or leave it empty for no cap.");
    if (await run(() => setCap({ projectId: id, maxCostUsd: value }), value === null ? "Cap removed" : `Cap set to $${value} per run`)) setCapText(null);
  }

  return (
    <div className="settings-embed mt-5 grid gap-6">
      <p className="max-w-xl text-[14px] leading-6 text-[#8B93A1]">
        These reach guarded runs that turn on <code>remoteKillSwitch</code> (<code>remote_kill_switch</code> in Python). They check at the start and every 2 seconds by default. <Link href="/docs/spend-guard" className="!text-[#E6E9EE] underline underline-offset-4">How the guard works</Link>
      </p>
      {known && !canChange ? <RoleNote need="change" /> : null}

      <div className={`${box} flex items-center justify-between gap-4`}>
        <span>
          <span className="block font-mono text-sm text-[#E6E9EE]">{stopped ? "Stop switch is on" : "Agents may run"}</span>
          <span className="block text-[13px] text-[#8B93A1]">{stopped ? "Guarded runs with remoteKillSwitch on refuse new steps until this is turned off." : canChange ? "Turn on to stop guarded runs that have remoteKillSwitch on. Each one refuses its next step once it sees the switch." : "The stop switch is off."}</span>
        </span>
        {canChange ? <Switch on={stopped} label="Stop every agent" onToggle={() => void (stopped ? run(() => clear({ projectId: id, scope: "project" }), "Agents may run again") : run(() => stop({ projectId: id }), "Stop switch is on"))} /> : null}
      </div>

      <div className={box}>
        <p className={eyebrow}>Cost cap per run</p>
        <p className="mt-2 text-[13px] text-[#8B93A1]">Applies to guarded runs with remoteKillSwitch on. Once a run reaches this, its next step is refused, so the last call can go past it. If the run has its own limit, the lower one wins.</p>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <span className="font-mono text-sm text-[#8B93A1]">$</span>
          <input aria-label="Cost cap per run in dollars" inputMode="decimal" placeholder="No cap" value={capText} disabled={!canChange} onChange={(event) => setCapText(event.target.value)} className="h-9 w-32 border border-[#262C35] bg-[#0B0D10] px-3 font-mono text-[12px] text-[#E6E9EE] outline-none focus:border-[#F4D44D]" />
          {canChange ? <button type="button" className={button} onClick={() => void saveCap()}>Save cap</button> : null}
        </div>
      </div>

      {others.length ? (
        <div className={box}>
          <p className={eyebrow}>Stopped runs and agents</p>
          <ul className="mt-3 divide-y divide-[#1F242C]">
            {others.map((halt) => (
              <li key={`${halt.scope}:${halt.target}`} className="flex items-center justify-between gap-4 py-3">
                <span className="min-w-0">
                  <span className="block truncate font-mono text-[12px] text-[#E6E9EE]">{halt.scope === "agent" ? "Agent" : "Run"} {halt.target}</span>
                  <span className="block truncate text-[12px] text-[#8B93A1]">{halt.reason}</span>
                </span>
                {canChange ? <button type="button" className={button} onClick={() => void run(() => clear({ projectId: id, scope: halt.scope, target: halt.target }), "Halt lifted")}>Let it run</button> : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {notice ? <p role="status" className="font-mono text-[11px] text-[#8B93A1]">{notice === "upgrade" ? upgrade : notice}</p> : !state.paid ? <p className="text-[13px] text-[#8B93A1]">{upgrade}</p> : null}
    </div>
  );
}
