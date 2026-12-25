"use client";

import { InviteScope } from "@/components/dashboard/invite-scope";
import Link from "next/link";
import { memberLimitHint } from "@/lib/project-errors";
import { UserAvatar } from "@/components/dashboard/user-avatar";
import { useCallback, useEffect, useState } from "react";
import { useQuery } from "convex/react";
import { Copy, Shield, Trash2, UserPlus, X } from "lucide-react";
import { authClient } from "@/lib/auth-client";
import { seatCounterLabel } from "@/lib/plan-limits";
import { workspaceSlug } from "@/lib/workspace-slug";
import { api } from "../../../convex/_generated/api";
import { RemoveMemberDialog, type LeavingMember } from "./remove-member-dialog";
import { Button, card, eyebrow, field } from "./settings-kit";
import { Skeleton } from "@/components/ui/skeleton";

type Role = "admin" | "member" | "annotator" | "viewer";
type Invitation = { id: string; email: string; role: string; status: string; expiresAt: string | Date };

const ROLE_HELP: Record<string, string> = {
  owner: "Full control, including billing.",
  admin: "Manage the team and project settings.",
  member: "Open traces, add notes, share traces.",
  annotator: "Open traces, add notes and labels, work the review queue. Can't change or share anything else.",
  viewer: "Open traces and read notes. Can't change or share anything.",
};
const selectClass = "h-9 border border-[#262C35] bg-[#0B0D10] px-2 font-mono text-[10px] uppercase text-[#E6E9EE] outline-none focus:border-[#F4D44D]";
const danger = "!border-[#FF6B6B]/40 !text-[#FF6B6B] hover:!border-[#FF6B6B]";
const dividedCard = `${card} divide-y divide-[#262C35]`;

type AuthResult<T> = { data?: T | null; error?: { message?: string } | null };

/** Runs one team call and returns its result, or an error message when it fails or rejects, so a dropped connection never ends as an unhandled rejection. */
export async function runTeamCall<T>(call: () => Promise<AuthResult<T>>, failure: string): Promise<{ data: T | null; error: string | null }> {
  try {
    const result = await call();
    if (result.error) return { data: null, error: result.error.message || failure };
    return { data: result.data ?? null, error: null };
  } catch {
    return { data: null, error: `${failure} Check your connection and try again.` };
  }
}

/** The Members page: the same roster and controls as workspace settings, with the plan's seat count. */
export function WorkspaceMembers() {
  const seats = useQuery(api.billing.getMySeatLimit, {});
  return <ProjectMembers seatLimit={seats?.limit} />;
}

export function ProjectMembers({ decor = true, seatLimit }: { /** People the plan allows (null = no limit); the seat counter shows only when given. */ seatLimit?: number | null; /** Shows the page heading and counters. */ decor?: boolean }) {
  const { data: session, isPending: sessionPending } = authClient.useSession();
  const { data: organization, isPending: organizationPending, refetch } = authClient.useActiveOrganization();
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<Role>("member");
  const [status, setStatus] = useState("");
  const [inviting, setInviting] = useState(false);
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [removing, setRemoving] = useState<LeavingMember | null>(null);

  const organizationId = organization?.id;
  const myRole = organization?.members?.find((member) => member.userId === session?.user.id)?.role;
  const canManage = myRole === "owner" || myRole === "admin";

  const loadInvitations = useCallback(async () => {
    if (!organizationId) return;
    const result = await runTeamCall(() => authClient.organization.listInvitations({ query: { organizationId } }), "Could not load pending invitations.");
    if (result.error) return setStatus(result.error);
    setInvitations(((result.data ?? []) as Invitation[]).filter((invitation) => invitation.status === "pending"));
  }, [organizationId]);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { if (canManage) void loadInvitations(); }, [canManage, loadInvitations]);

  const inviteLink = (id: string) => `${window.location.origin}/accept-invitation?id=${id}`;

  async function invite() {
    if (!canManage || !organization || !inviteEmail.trim()) return;
    setInviting(true);
    setStatus("");
    const result = await runTeamCall(() => authClient.organization.inviteMember({
      email: inviteEmail.trim(),
      role: inviteRole,
      organizationId: organization.id,
    }), "Could not create the invitation.");
    setInviting(false);
    if (result.error) return setStatus(result.error);
    setInviteEmail("");
    await loadInvitations();
    setStatus("Invitation emailed. You can also copy its link below. It works for 7 days.");
  }

  async function copy(text: string) {
    try { await navigator.clipboard.writeText(text); setStatus("Link copied."); } catch { setStatus(text); }
  }

  async function revoke(invitationId: string) {
    const result = await runTeamCall(() => authClient.organization.cancelInvitation({ invitationId }), "Could not cancel the invitation.");
    if (result.error) return setStatus(result.error);
    await loadInvitations();
  }

  async function changeRole(memberId: string, role: Role) {
    if (!organization) return;
    const result = await runTeamCall(() => authClient.organization.updateMemberRole({ memberId, role, organizationId: organization.id }), "Could not change the role.");
    setStatus(result.error ?? "Role updated.");
    await refetch();
  }

  if (sessionPending || organizationPending) return <div className="space-y-4">{[1, 2, 3].map((item) => <Skeleton key={item} className="h-12 w-full rounded-none bg-[#161B22]" />)}</div>;
  if (!organization) return <PersonalMember name={session?.user.name || "You"} email={session?.user.email || ""} />;

  const people = organization.members?.length ?? 0;
  const limitHint = memberLimitHint(status);
  const inviteForm = <>
    <input value={inviteEmail} onChange={(event) => setInviteEmail(event.target.value)} placeholder="teammate@example.com" type="email" aria-label="Teammate email" className={`${field} h-9 !w-52 !py-0 text-[10px]`} />
    <select value={inviteRole} onChange={(event) => setInviteRole(event.target.value as Role)} aria-label="Role" className={selectClass}><option value="member">Developer</option><option value="annotator">Annotator</option><option value="viewer">Viewer</option><option value="admin">Admin</option></select>
    <Button tone="primary" onClick={() => void invite()} disabled={inviting || !inviteEmail.trim()} className="h-9"><UserPlus className="size-4" />{inviting ? "Creating..." : "Invite by email"}</Button>
  </>;

  return <div className="space-y-6">
    {decor ? <TeamHeader people={people} pending={canManage ? invitations.length : 0} /> : null}
    <div className={dividedCard}>
      {organization.members?.map((membership) => {
        const isMe = membership.userId === session?.user.id;
        const editable = canManage && !isMe && membership.role !== "owner";
        return <MemberRow key={membership.id} name={membership.user.name} email={membership.user.email} image={membership.user.image} isMe={isMe} role={membership.role}>
          {editable ? <>
            <select value={membership.role} onChange={(event) => void changeRole(membership.id, event.target.value as Role)} aria-label={`Role for ${membership.user.name}`} className={selectClass}><option value="admin">Admin</option><option value="member">Developer</option><option value="annotator">Annotator</option><option value="viewer">Viewer</option></select>
            <button type="button" onClick={() => setRemoving({ memberId: membership.id, userId: membership.userId, name: membership.user.name })} aria-label={`Remove ${membership.user.name}`} title="Remove from team" className="flex size-9 items-center justify-center border border-[#262C35] text-[#8B93A1] hover:border-[#FF6B6B] hover:text-[#FF6B6B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4D44D]"><Trash2 className="size-4" /></button>
          </> : null}
        </MemberRow>;
      })}
      <EmptySeat text={canManage ? (seatLimit === undefined ? "Empty seat" : `Empty seat · ${seatCounterLabel(seatLimit, people + invitations.length)}`) : "Only owners and admins can change the team"}>{canManage ? inviteForm : null}</EmptySeat>
    </div>
    {canManage ? <InviteScope workspace={organization.name} /> : null}
    {canManage && invitations.length > 0 ? <div className="space-y-2">
      <h4 className={eyebrow}>Waiting to join</h4>
      <div className={dividedCard}>
        {invitations.map((invitation) => <div key={invitation.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
          <div><p className="font-mono text-[13px] text-[#E6E9EE]">{invitation.email}</p><p className="font-mono text-[11px] text-[#8B93A1]">{formatRole(invitation.role)} · expires {new Date(invitation.expiresAt).toLocaleDateString()}</p></div>
          <div className="flex gap-2">
            <Button onClick={() => void copy(inviteLink(invitation.id))} className="h-9"><Copy className="size-3" />Copy link</Button>
            <Button tone="danger" onClick={() => void revoke(invitation.id)} className={`h-9 ${danger}`}><X className="size-3" />Cancel</Button>
          </div>
        </div>)}
      </div>
    </div> : null}
    {status ? <p role="status" className="border border-[#262C35] bg-[#0E1115] p-3 font-mono text-[10px] text-[#8B93A1]">{status}{limitHint ? <> <Link href={limitHint.href} className="!text-[#E6E9EE] underline underline-offset-4">{limitHint.label}</Link></> : null}</p> : null}
    {removing ? <RemoveMemberDialog
      member={removing}
      organization={organization}
      remove={async () => (await runTeamCall(() => authClient.organization.removeMember({ memberIdOrEmail: removing.memberId, organizationId: organization.id }), "Could not remove them.")).error}
      onClose={() => setRemoving(null)}
      onDone={(message) => { setRemoving(null); setStatus(message); void refetch(); }}
    /> : null}
    <RoleStrip />
    <div className="flex items-start gap-4 border border-[#262C35] bg-[#0E1115] p-4"><Shield className="mt-0.5 size-5 shrink-0 text-[#8B93A1]" /><p className="font-mono text-[10px] leading-relaxed text-[#8B93A1]">Access is checked on the server for every request. Removing someone ends their access right away.</p></div>
  </div>;
}

/** Pixel heading with the people and pending-invite counters. */
export function TeamHeader({ people, pending }: { people: number; pending: number }) {
  const counter = (label: string, value: number) => <div><p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#6B7380]">{label}</p><p className="mt-1 font-pixel text-2xl leading-none text-[#E6E9EE]">{value}</p></div>;
  return <div className="flex flex-wrap items-end justify-between gap-4">
    <div><h1 className="font-pixel text-4xl leading-none tracking-[-0.04em] text-[#E6E9EE]">Team</h1><p className="mt-2 text-[13px] text-[#8B93A1]">Who can see this workspace&apos;s projects, and what they can change.</p></div>
    <div className="flex gap-8">{counter("People", people)}{counter("Pending invites", pending)}</div>
  </div>;
}

/** The bottom roster row: a plus box, a short line, and the invite or create action. */
export function EmptySeat({ text, children }: { text: string; children?: React.ReactNode }) {
  return <div className="flex flex-wrap items-center justify-between gap-3 p-4">
    <div className="flex items-center gap-3"><span aria-hidden className="flex size-10 shrink-0 items-center justify-center border border-[#262C35] font-mono text-[16px] text-[#8B93A1]">+</span><p className="font-mono text-[11px] text-[#8B93A1]">{text}</p></div>
    <div className="flex flex-wrap items-center gap-2">{children}</div>
  </div>;
}

/** What each role the team page offers can do. */
export function RoleStrip() {
  return <div className="grid border-l border-t border-[#262C35] sm:grid-cols-2 lg:grid-cols-4">
    {(["admin", "member", "annotator", "viewer"] as const).map((role) => <div key={role} className="border-b border-r border-[#262C35] bg-[#0E1115] p-4"><p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#E6E9EE]">{formatRole(role)}</p><p className="mt-2 text-[13px] leading-relaxed text-[#8B93A1]">{ROLE_HELP[role]}</p></div>)}
  </div>;
}

function PersonalMember({ name, email }: { name: string; email: string }) {
  const [organizationName, setOrganizationName] = useState("");
  const [message, setMessage] = useState("");
  async function createOrganization() {
    const result = await runTeamCall(() => authClient.organization.create({ name: organizationName.trim(), slug: workspaceSlug(organizationName) }), "Could not create workspace.");
    if (result.error) return setMessage(result.error);
    if (result.data) {
      const active = await runTeamCall(() => authClient.organization.setActive({ organizationId: result.data!.id }), "Workspace created, but it could not be opened.");
      if (active.error) return setMessage(active.error);
    }
    setMessage("Workspace created.");
  }
  return <div className="space-y-6"><TeamHeader people={1} pending={0} /><div className={dividedCard}><MemberRow name={name} email={email} role="owner" isMe /><EmptySeat text="Personal project, only visible to you"><input value={organizationName} onChange={(event) => setOrganizationName(event.target.value)} placeholder="Workspace name" aria-label="Workspace name" className={`${field} h-9 !w-52 !py-0 text-[10px]`} /><Button tone="primary" onClick={() => void createOrganization()} disabled={!organizationName.trim()} className="h-9">Create workspace</Button></EmptySeat></div>{message ? <p className="font-mono text-[10px] text-[#8B93A1]">{message}</p> : null}<RoleStrip /></div>;
}

function formatRole(role: string) { return role === "owner" ? "Owner" : role === "admin" ? "Admin" : role === "member" ? "Developer" : role === "annotator" ? "Annotator" : role === "viewer" ? "Viewer" : role; }

export function MemberRow({ name, email, image, role, isMe, children }: { name: string; email: string; image?: string | null; role: string; isMe?: boolean; children?: React.ReactNode }) {
  return <div className="flex flex-wrap items-center justify-between gap-3 p-4">
    <div className="flex min-w-0 items-center gap-3"><UserAvatar image={image} name={name} size={32} className="text-xs uppercase" /><div className="min-w-0"><p className="font-mono text-[13px] text-[#E6E9EE]">{name}{isMe ? <span className="ml-1 text-[10px] text-[#8B93A1]">(you)</span> : null}</p><p className="truncate font-mono text-[11px] text-[#8B93A1]">{email}</p></div></div>
    <div className="flex items-center gap-2">{children ?? <span className="border border-[#F4D44D] px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-[0.12em] text-[#F4D44D]">{formatRole(role)}</span>}</div>
  </div>;
}
