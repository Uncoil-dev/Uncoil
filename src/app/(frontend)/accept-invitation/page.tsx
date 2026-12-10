"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { ArrowRight } from "lucide-react";
import { AuthFrame } from "@/components/auth/auth-frame";
import { AuthNightPanel } from "@/components/auth/auth-scene-shell";
import type { AuthPanel } from "@/components/auth/auth-panels";
import { authClient } from "@/lib/auth-client";

const TEAM_PANEL: AuthPanel = {
  title: "One place for the whole team.",
  body: "Everyone in the workspace sees the same runs, failures and costs, so nobody has to forward a screenshot.",
  picture: {
    src: "/images/product-screens/costs-2.webp",
    w: 2000,
    h: 1101,
    crop: { x: 0, y: 90, w: 2000, h: 530 },
    alt: "The Uncoil costs page a team shares: total cost, cost per trace, cost per day and tokens",
  },
  notes: [],
  rest: 0,
};

const BUTTON = "active-press mt-4 flex h-12 w-full items-center justify-between border-2 border-[#090909] bg-[#f4d44d] px-4 font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-[#090909] shadow-[5px_5px_0_0_#090909] transition-[transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:shadow-[7px_7px_0_0_#090909] disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:translate-y-0";

export default function AcceptInvitationPage() {
  const invitationId = useSearchParams().get("id");
  const { data: session, isPending } = authClient.useSession();
  const [message, setMessage] = useState("");
  const [accepted, setAccepted] = useState(false);
  const [pending, setPending] = useState(false);
  const userId = session?.user.id;
  const [found, setFound] = useState<{ key: string; workspace: string; from: string } | null>(null);
  const lookupKey = `${invitationId}:${userId}`;
  // A name looked up for another account or invitation is never shown.
  const invite = found?.key === lookupKey ? found : null;

  // Names the workspace and who sent the invite once the invited person is signed in. Display only:
  // accepting checks the invitation again on its own.
  useEffect(() => {
    if (!invitationId || !userId) return;
    let live = true;
    void authClient.organization.getInvitation({ query: { id: invitationId } }).then((result) => {
      if (live && result.data) setFound({ key: `${invitationId}:${userId}`, workspace: result.data.organizationName, from: result.data.inviterEmail });
    });
    return () => {
      live = false;
    };
  }, [invitationId, userId]);

  async function accept() {
    if (!invitationId) return;
    setPending(true);
    const invitation = await authClient.organization.getInvitation({ query: { id: invitationId } });
    if (invitation.error) {
      const raw = invitation.error.message || "This invitation is unavailable.";
      setMessage(raw.toLowerCase().includes("expired") ? "This invitation has expired." : "This invitation is missing or no longer available.");
      setPending(false);
      return;
    }
    const result = await authClient.organization.acceptInvitation({ invitationId });
    setPending(false);
    if (result.error) {
      const raw = result.error.message || "Could not accept invitation.";
      const lower = raw.toLowerCase();
      setAccepted(false);
      setMessage(lower.includes("expired") ? "This invitation has expired." : lower.includes("already") ? "This invitation has already been accepted." : lower.includes("email") || lower.includes("member") ? "This invitation belongs to a different account. Sign out and use the invited email address." : raw);
      return;
    }
    setAccepted(true);
    setMessage("Invitation accepted. Your workspace is ready.");
    const organizationId = invitation.data?.organizationId;
    if (organizationId) await authClient.organization.setActive({ organizationId });
  }

  const signInUrl = `/sign-in?redirect=${encodeURIComponent(`/accept-invitation?id=${invitationId || ""}`)}`;
  return (
    <AuthFrame
      next="sign-in"
      marks="invite"
      title={invite ? `Join ${invite.workspace}` : "Join your team"}
      line={invite ? `${invite.from} invited you to share runs, failures and costs in this workspace.` : "You were invited to a workspace on Uncoil, to share runs, failures and costs with the team."}
      form={
        <div>
          {!invitationId ? <Notice>This invitation link is incomplete.</Notice> : isPending ? <Notice>Checking your account…</Notice> : !session ? <><Notice>Sign in with the invited email address, then come back here to accept.</Notice><ActionLink href={signInUrl}>Sign in to continue</ActionLink></> : accepted ? null : <button disabled={pending} onClick={() => void accept()} className={BUTTON}><span>{pending ? "Accepting…" : "Accept invitation"}</span><ArrowRight className="size-4" aria-hidden="true" /></button>}
          {message ? <Notice>{message}</Notice> : null}
          {session && accepted ? <ActionLink href="/dashboard">Open dashboard</ActionLink> : null}
        </div>
      }
      aside={<AuthNightPanel panel={TEAM_PANEL} />}
      asideLabel="What the team shares"
    />
  );
}

function Notice({ children }: { children: React.ReactNode }) { return <p role="status" className="mt-4 border-l-4 border-[#090909] bg-white p-4 text-sm leading-6 text-black/75 first:mt-0">{children}</p>; }
function ActionLink({ href, children }: { href: string; children: React.ReactNode }) { return <Link href={href} className={BUTTON}>{children}<ArrowRight className="size-4" aria-hidden="true" /></Link>; }
