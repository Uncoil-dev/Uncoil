"use client";

import Link from "next/link";
import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { RoleNote, useProjectAccess } from "@/components/dashboard/project-access";
import { SettingsBlock, SettingsLoading, SettingsRow, settingsButton, settingsField } from "@/components/dashboard/settings/settings-ui";
import { RunCosts } from "@/components/dashboard/settings/settings-visuals";
import { Switch } from "@/components/dashboard/project-notifications";

/** Settings > Spend guard: stop every agent in the project, cap what one run may cost, and lift halts. */
export function SpendGuardSettings({ projectId }: { projectId: string }) {
  const id = projectId as Id<"projects">;
  const state = useQuery(api.guardHalts.forProject, { projectId: id });
  const stop = useMutation(api.guardHalts.stopProject);
  const clear = useMutation(api.guardHalts.clearHalt);
  const setCap = useMutation(api.guardHalts.setProjectCap);
  const runs = useQuery(api.agentRuns.getRecentRunsByProject, { projectId: id });
  const { canChange, known } = useProjectAccess(projectId);
  const [cap, setCapText] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  if (!state) return <SettingsLoading />;

  const stopped = state.halts.some((halt) => halt.scope === "project");
  const others = state.halts.filter((halt) => halt.scope !== "project");
  const capText = cap ?? (state.maxCostUsd === null ? "" : String(state.maxCostUsd));
  const upgrade = <>Turning things on is part of Pro and Team. <Link href={`/dashboard/${projectId}/settings?tab=billing`} className="!text-[#E6E9EE] underline underline-offset-4">See plans</Link>.</>;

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

  const typed = Number(capText);
  const shownCap = capText.trim() && Number.isFinite(typed) && typed > 0 ? typed : null;

  return (
    <>
      <SettingsBlock
        title="Stop switch and cost cap"
        text={<>These reach guarded runs that turn on <code>remoteKillSwitch</code> (<code>remote_kill_switch</code> in Python). They check at the start and every 2 seconds by default. <Link href="/docs/spend-guard" className="!text-[#E6E9EE] underline underline-offset-4">How the guard works</Link></>}
      >
        {known && !canChange ? <div className="p-4"><RoleNote need="change" /></div> : null}
        <SettingsRow
          name={stopped ? "Stop switch is on" : "Stop switch is off"}
          text={stopped ? "Guarded runs with remoteKillSwitch on refuse new steps until this is turned off." : canChange ? "Agents run as normal. Turn it on to stop guarded runs that have remoteKillSwitch on. Each one refuses its next step once it sees the switch." : "Agents run as normal."}
        >
          {canChange ? <Switch on={stopped} label="Stop every agent" onToggle={() => void (stopped ? run(() => clear({ projectId: id, scope: "project" }), "Agents may run again") : run(() => stop({ projectId: id }), "Stop switch is on"))} /> : null}
        </SettingsRow>
        <SettingsRow name="Cost cap per run" text="Once a run reaches this, its next step is refused, so the last call can go past it. If the run has its own limit, the lower one wins.">
          <span className="font-mono text-[13px] text-[#8B93A1]">$</span>
          <input aria-label="Cost cap per run in dollars" inputMode="decimal" placeholder="No cap" value={capText} disabled={!canChange} onChange={(event) => setCapText(event.target.value)} className={`${settingsField} w-24`} />
          {canChange ? <button type="button" className={settingsButton} onClick={() => void saveCap()}>Save cap</button> : null}
        </SettingsRow>
        {runs ? <div className="p-4"><RunCosts costs={runs.map((item) => item.totalCostUsd).reverse()} cap={shownCap} /></div> : null}
      </SettingsBlock>
      {notice ? <p role="status" className="text-[13px] text-[#8B93A1]">{notice === "upgrade" ? upgrade : notice}</p> : !state.paid ? <p className="text-[13px] text-[#8B93A1]">{upgrade}</p> : null}

      {others.length ? (
        <SettingsBlock title="Stopped runs and agents">
          {others.map((halt) => (
            <SettingsRow key={`${halt.scope}:${halt.target}`} name={<span className="break-all font-mono text-[12.5px]">{halt.scope === "agent" ? "Agent" : "Run"} {halt.target}</span>} text={halt.reason}>
              {canChange ? <button type="button" className={settingsButton} onClick={() => void run(() => clear({ projectId: id, scope: halt.scope, target: halt.target }), "Halt lifted")}>Let it run</button> : null}
            </SettingsRow>
          ))}
        </SettingsBlock>
      ) : null}
    </>
  );
}
