"use client";

import { InviteScope } from "@/components/dashboard/invite-scope";
import Link from "next/link";
import { memberLimitHint } from "@/lib/project-errors";
import { UserAvatar } from "@/components/dashboard/user-avatar";
import { useCallback, useEffect, useState } from "react";
import { Copy, Trash2, UserPlus, X } from "lucide-react";
import { authClient } from "@/lib/auth-client";
import { seatCounterLabel } from "@/lib/plan-limits";
import { RemoveMemberDialog, type LeavingMember } from "./remove-member-dialog";
import { Button, field } from "./settings-kit";
import { SettingsBlock, SettingsRow } from "./settings/settings-ui";
import { Seats } from "./settings/settings-visuals";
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
const selectClass = "h-8 border border-[#262C35] bg-[#0B0D10] px-2 text-[12.5px] text-[#E6E9EE] outline-none focus:border-[#F4D44D]";
const danger = "!border-[#FF6B6B]/40 !text-[#FF6B6B] hover:!border-[#FF6B6B]";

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

/** The open workspace's people, its seats and invitations, and what each role may do. */
export function ProjectMembers({ seatLimit }: { /** People the plan allows (null = no limit); the seats show only once it is known. */ seatLimit?: number | null }) {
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
  if (!organization) return null;

  const people = organization.members?.length ?? 0;
  const limitHint = memberLimitHint(status);
  const inviteForm = <form onSubmit={(event) => { event.preventDefault(); void invite(); }} className="contents">
    <input value={inviteEmail} onChange={(event) => setInviteEmail(event.target.value)} placeholder="teammate@example.com" type="email" aria-label="Teammate email" className={`${field} h-8 !w-52 !py-0`} />
    <select value={inviteRole} onChange={(event) => setInviteRole(event.target.value as Role)} aria-label="Role" className={selectClass}><option value="member">Developer</option><option value="annotator">Annotator</option><option value="viewer">Viewer</option><option value="admin">Admin</option></select>
    <Button type="submit" tone="primary" disabled={inviting || !inviteEmail.trim()}><UserPlus className="size-4" />{inviting ? "Creating..." : "Invite by email"}</Button>
  </form>;

  return <>
    {seatLimit === undefined ? null : <SettingsBlock title="Seats"><div className="p-4"><Seats people={(organization.members ?? []).map((member) => ({ id: member.userId, name: member.user.name, image: member.user.image }))} invited={canManage ? invitations.length : 0} limit={seatLimit} /></div></SettingsBlock>}
    <SettingsBlock title="People" text={canManage ? <InviteScope workspace={organization.name} /> : undefined}>
      {organization.members?.map((membership) => {
        const isMe = membership.userId === session?.user.id;
        const editable = canManage && !isMe && membership.role !== "owner";
        return <MemberRow key={membership.id} id={membership.userId} name={membership.user.name} email={membership.user.email} image={membership.user.image} isMe={isMe} role={membership.role}>
          {editable ? <>
            <select value={membership.role} onChange={(event) => void changeRole(membership.id, event.target.value as Role)} aria-label={`Role for ${membership.user.name}`} className={selectClass}><option value="admin">Admin</option><option value="member">Developer</option><option value="annotator">Annotator</option><option value="viewer">Viewer</option></select>
            <button type="button" onClick={() => setRemoving({ memberId: membership.id, userId: membership.userId, name: membership.user.name })} aria-label={`Remove ${membership.user.name}`} title="Remove from team" className="flex size-8 items-center justify-center border border-[#262C35] text-[#8B93A1] hover:border-[#FF6B6B] hover:text-[#FF6B6B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4D44D]"><Trash2 className="size-4" /></button>
          </> : null}
        </MemberRow>;
      })}
      <EmptySeat text={canManage ? (seatLimit === undefined ? "Empty seat" : `Empty seat · ${seatCounterLabel(seatLimit, people + invitations.length)}`) : "Only owners and admins can change the team"}>{canManage ? inviteForm : null}</EmptySeat>
    </SettingsBlock>
    {canManage && invitations.length > 0 ? <SettingsBlock title="Waiting to join">
      {invitations.map((invitation) => <SettingsRow key={invitation.id} name={invitation.email} text={`${formatRole(invitation.role)}, expires ${new Date(invitation.expiresAt).toLocaleDateString()}`}>
        <Button onClick={() => void copy(inviteLink(invitation.id))}><Copy className="size-3" />Copy link</Button>
        <Button tone="danger" onClick={() => void revoke(invitation.id)} className={danger}><X className="size-3" />Cancel</Button>
      </SettingsRow>)}
    </SettingsBlock> : null}
    {status ? <p role="status" className="border border-[#262C35] bg-[#0E1115] p-3 text-[13px] text-[#8B93A1]">{status}{limitHint ? <> <Link href={limitHint.href} className="!text-[#E6E9EE] underline underline-offset-4">{limitHint.label}</Link></> : null}</p> : null}
    {removing ? <RemoveMemberDialog
      member={removing}
      organization={organization}
      remove={async () => (await runTeamCall(() => authClient.organization.removeMember({ memberIdOrEmail: removing.memberId, organizationId: organization.id }), "Could not remove them.")).error}
      onClose={() => setRemoving(null)}
      onDone={(message) => { setRemoving(null); setStatus(message); void refetch(); }}
    /> : null}
    <RoleStrip />
  </>;
}

/** The bottom roster row: a plus box, a short line, and the invite or create action. */
export function EmptySeat({ text, children }: { text: string; children?: React.ReactNode }) {
  return <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5">
    <div className="flex items-center gap-3"><span aria-hidden className="flex size-8 shrink-0 items-center justify-center border border-[#262C35] font-mono text-[16px] text-[#8B93A1]">+</span><p className="text-[13px] text-[#8B93A1]">{text}</p></div>
    <div className="flex flex-wrap items-center gap-2">{children}</div>
  </div>;
}

/** What each role the page offers can do. */
export function RoleStrip() {
  return <SettingsBlock title="What each role can do" text="Checked on the server for every request. Removing someone ends their access right away.">
    {(["admin", "member", "annotator", "viewer"] as const).map((role) => <div key={role} className="grid gap-x-4 px-4 py-2.5 text-[13px] leading-5 sm:grid-cols-[120px_minmax(0,1fr)]"><span className="text-[#E6E9EE]">{formatRole(role)}</span><span className="text-[#8B93A1]">{ROLE_HELP[role]}</span></div>)}
  </SettingsBlock>;
}

function formatRole(role: string) { return role === "owner" ? "Owner" : role === "admin" ? "Admin" : role === "member" ? "Developer" : role === "annotator" ? "Annotator" : role === "viewer" ? "Viewer" : role; }

export function MemberRow({ id, name, email, image, role, isMe, children }: { id?: string; name: string; email: string; image?: string | null; role: string; isMe?: boolean; children?: React.ReactNode }) {
  return <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5">
    <div className="flex min-w-0 items-center gap-3"><UserAvatar id={id} image={image} name={name} size={32} /><div className="min-w-0"><p className="text-[13px] text-[#E6E9EE]">{name}{isMe ? <span className="ml-1 text-[12px] text-[#8B93A1]">(you)</span> : null}</p><p className="truncate text-[12px] text-[#8B93A1]">{email}</p></div></div>
    <div className="flex items-center gap-2">{children ?? <span className="text-[13px] text-[#8B93A1]">{formatRole(role)}</span>}</div>
  </div>;
}
