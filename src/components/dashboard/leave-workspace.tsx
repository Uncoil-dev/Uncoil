"use client";

import { useState } from "react";
import { useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { authClient } from "@/lib/auth-client";
import { runTeamCall } from "./project-members";
import { Button, Notice } from "./settings-kit";
import { SettingsBlock, SettingsRow, settingsField } from "./settings/settings-ui";

type Member = { id: string; userId: string; role: string; user: { name: string; email: string } };
type Workspace = { id: string; name: string; members?: Member[] };
type WorkspaceProject = { _id: string; name: string; clerkOrgId: string | null; ownerId: string | null; workspacePlanOwnerId: string | null; aiCheckLevel: number };

// A role can hold several values, separated by commas.
const has = (member: Pick<Member, "role">, ...roles: string[]) => member.role.split(",").some((role) => roles.includes(role.trim()));

/** The last block of the Members page: the way out of the open workspace, for every role. */
export function LeaveWorkspace({ workspace }: { workspace: Workspace }) {
  const { data: session } = authClient.useSession();
  const [open, setOpen] = useState(false);
  const members = workspace.members ?? [];
  const me = members.find((member) => member.userId === session?.user.id);
  if (!me) return null;
  const others = members.filter((member) => member !== me);
  const alone = !others.length && has(me, "owner");

  return <SettingsBlock title="Leave workspace" tone="danger">
    {alone ? <SettingsRow name="You are the only person here" text="A workspace needs an owner, so you can't leave this one. Invite someone who can take it over, or switch to Personal and leave it as it is." /> : <SettingsRow name={`Leave ${workspace.name}`} text="You lose access within a minute. The workspace and its projects stay.">
      <Button tone="danger" onClick={() => setOpen(true)}>Leave workspace</Button>
    </SettingsRow>}
    {open ? <LeaveDialog workspace={workspace} me={me} others={others} onClose={() => setOpen(false)} /> : null}
  </SettingsBlock>;
}

function LeaveDialog({ workspace, me, others, onClose }: { workspace: Workspace; me: Member; others: Member[]; onClose: () => void }) {
  const projects = useQuery(api.projects.getProjectsByUserOrOrg);
  const [heirId, setHeirId] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const needsHeir = has(me, "owner") && !others.some((member) => has(member, "owner"));
  const heir = others.find((member) => member.id === heirId);
  // Right after a switch of workspace the list can still be the other one's, which would hide what stays behind.
  const facts = projects?.every((project) => project.clerkOrgId === workspace.id) ? leaveFacts(projects, me) : null;

  async function leave() {
    setBusy(true);
    setProblem("");
    const result = await leaveWorkspace(authClient.organization, workspace.id, needsHeir ? heir : undefined);
    if (result) {
      setProblem(result);
      setBusy(false);
      return;
    }
    // Reading the session renews the sign-in token. The full page load drops everything this tab still holds of the workspace.
    await authClient.getSession().catch(() => null);
    window.location.assign(new URL("/dashboard/projects", window.location.origin));
  }

  return <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
    <DialogContent className="max-h-[calc(100svh-2rem)] gap-0 overflow-y-auto border-[#262C35] bg-[#0B0D10] p-0 text-[#E6E9EE] sm:max-w-lg [&_[data-slot=dialog-close]]:text-[#8B93A1]">
      <div className="border-b border-[#1F242C] px-5 py-4 pr-12">
        <DialogTitle className="break-words text-[16px] text-[#E6E9EE]">Leave {workspace.name}?</DialogTitle>
        <DialogDescription className="mt-1 text-[13px] text-[#8B93A1]">You lose access to its projects and runs within a minute. To come back you need a new invitation.</DialogDescription>
      </div>
      <div className="space-y-4 px-5 py-4">
        {needsHeir ? <label className="block text-[13px] text-[#E6E9EE]">You are the only owner. Who takes over?
          <select value={heirId} disabled={busy} onChange={(event) => setHeirId(event.target.value)} className={`${settingsField} mt-2 block w-full`}>
            <option value="">Pick a person</option>
            {others.map((member) => <option key={member.id} value={member.id}>{member.user.name} ({member.user.email})</option>)}
          </select>
          <span className="mt-1.5 block leading-5 text-[#8B93A1]">They become an owner, with full control of the workspace.</span>
        </label> : null}
        {facts ? <LeaveFacts facts={facts} workspace={workspace.name} /> : <p role="status" className="text-[13px] text-[#8B93A1]">Checking what stays behind...</p>}
        <Notice text={problem} bad />
      </div>
      <div className="flex flex-wrap justify-end gap-2 border-t border-[#1F242C] px-5 py-4">
        <Button onClick={onClose} disabled={busy}>Cancel</Button>
        <Button tone="danger" onClick={() => void leave()} disabled={busy || !facts || (needsHeir && !heir)}>{busy ? "Leaving..." : heir && needsHeir ? `Make ${heir.user.name} owner and leave` : "Leave workspace"}</Button>
      </div>
    </DialogContent>
  </Dialog>;
}

type TeamClient = {
  updateMemberRole: (args: { memberId: string; role: "owner"; organizationId: string }) => Promise<{ error?: { message?: string } | null }>;
  leave: (args: { organizationId: string }) => Promise<{ error?: { message?: string } | null }>;
};

/** Hands the workspace over first when an heir is given, then leaves. Returns what went wrong, or null. */
export async function leaveWorkspace(client: TeamClient, organizationId: string, heir?: Member): Promise<string | null> {
  if (heir) {
    const handed = await runTeamCall(() => client.updateMemberRole({ memberId: heir.id, role: "owner", organizationId }), `Could not make ${heir.user.name} an owner, so you are still here.`);
    if (handed.error) return handed.error;
  }
  const left = await runTeamCall(() => client.leave({ organizationId }), "Could not leave the workspace.");
  if (!left.error) return null;
  return heir ? `${heir.user.name} is an owner now, but you have not left yet. ${left.error}` : left.error;
}

/** The project list holds the newest 50. */
const LISTED = 50;

/** What leaving means for the workspace's projects: those this person made and those their plan or card pays for. */
export function leaveFacts(projects: WorkspaceProject[], me: Pick<Member, "userId" | "role">) {
  const nameOf = (project: WorkspaceProject) => project.name;
  const mine = projects.filter((project) => project.ownerId === me.userId);
  const owns = has(me, "owner");
  const manages = owns || has(me, "admin");
  return {
    mine: mine.map(nameOf),
    /** Made by this person and not covered by someone else's plan, so they go on counting against theirs. */
    onMyPlan: mine.filter((project) => project.workspacePlanOwnerId === null).map(nameOf),
    /** Made by teammates and covered by this person's plan until they leave. */
    losePlan: projects.filter((project) => project.workspacePlanOwnerId === me.userId).map(nameOf),
    /** Extra AI checks this person may have bought. The buyer's card pays, and who that was is not saved with the project. */
    paidChecks: projects.filter((project) => project.aiCheckLevel > 0 && (manages || project.ownerId === me.userId)).map(nameOf),
    /** Seats and company sign-in come from the plans of the workspace's owners and projects. */
    owns,
    partial: projects.length >= LISTED,
  };
}

const names = (list: string[]) => (list.length > 3 ? `${list.slice(0, 3).join(", ")} and ${list.length - 3} more` : list.length > 1 ? `${list.slice(0, -1).join(", ")} and ${list.at(-1)}` : list[0]);

export function LeaveFacts({ facts, workspace }: { facts: ReturnType<typeof leaveFacts>; workspace: string }) {
  const { mine, onMyPlan, losePlan, paidChecks, owns, partial } = facts;
  return <>
    <ul className="list-disc space-y-1.5 break-words pl-5 text-[13px] leading-5 text-[#8B93A1]">
      {mine.length ? <li><span className="text-[#E6E9EE]">{names(mine)}</span> {mine.length === 1 ? "stays" : "stay"} in {workspace}. You can&apos;t open or delete {mine.length === 1 ? "it" : "them"} after you leave.</li> : null}
      {onMyPlan.length ? <li>{names(onMyPlan)} still {onMyPlan.length === 1 ? "uses" : "use"} your plan and {onMyPlan.length === 1 ? "counts" : "count"} toward your limits, until an owner or admin deletes {onMyPlan.length === 1 ? "it" : "them"}.</li> : null}
      {losePlan.length ? <li>Your plan no longer covers {names(losePlan)}. {losePlan.length === 1 ? "It goes" : "They go"} back to the plan of the person who made {losePlan.length === 1 ? "it" : "them"}.</li> : null}
      {owns ? <li>If {workspace} relies on your plan, its seat limit can go down and company sign-in can stop.</li> : null}
      <li>API keys keep working, also ones you made.</li>
      <li>Your account, your plan and your personal projects do not change.</li>
      {partial ? <li>Only the {LISTED} newest projects are checked here. The same goes for older ones.</li> : null}
    </ul>
    {paidChecks.length ? <p role="alert" className="border border-[#5a2a2a] px-3 py-2 text-[13px] leading-5 text-[#ff9d9d]">{names(paidChecks)} {paidChecks.length === 1 ? "has" : "have"} extra monthly AI checks. If you bought them, your card is still charged after you leave. Stop them first under Billing and usage.</p> : null}
  </>;
}
