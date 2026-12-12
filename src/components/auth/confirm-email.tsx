"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRight, MailCheck } from "lucide-react";
import { authClient } from "@/lib/auth-client";
import { friendlyAuthError } from "@/lib/auth-errors";

export const CHECK_EMAIL_PATH = "/sign-up/check-email";
const RESEND_WAIT_SECONDS = 30;
/** Where the link in the email lands: the sign-in handoff, then setup. */
export const AFTER_CONFIRM_PATH = "/auth/callback?redirect_url=%2Fonboarding";

const primary = "flex h-12 w-full items-center justify-between border-2 border-[#090909] bg-[#f4d44d] px-4 font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-black shadow-[5px_5px_0_0_#090909] transition-[transform,box-shadow] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] enabled:hover:-translate-x-0.5 enabled:hover:-translate-y-0.5 enabled:hover:shadow-[7px_7px_0_0_#090909] disabled:cursor-not-allowed disabled:opacity-60 disabled:shadow-none";
const quiet = "font-mono text-[10px] uppercase tracking-[0.12em] text-black/70 underline underline-offset-4 hover:text-black disabled:opacity-50";

/**
 * Shown after an email sign-up, and to anyone signed in whose email is not confirmed yet: the address
 * the link went to, a way to send it again, and a way to start over with another address.
 */
export function ConfirmEmail() {
  const { data: session, isPending } = authClient.useSession();
  const email = session?.user.email ?? "";
  const [wait, setWait] = useState(0);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (wait <= 0) return;
    const timer = window.setTimeout(() => setWait((left) => left - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [wait]);

  // Confirmed in another tab or already confirmed: carry on into setup.
  useEffect(() => {
    if (session?.user.emailVerified) window.location.replace(AFTER_CONFIRM_PATH);
  }, [session?.user.emailVerified]);

  async function resend() {
    setBusy(true);
    const result = await authClient
      .sendVerificationEmail({ email, callbackURL: new URL(AFTER_CONFIRM_PATH, window.location.origin).href })
      .catch((error: unknown) => ({ error }));
    setBusy(false);
    if (result.error) return setNote(friendlyAuthError(result.error, "We could not send the email. Try again in a minute."));
    setNote(`Sent again to ${email}. It can take a minute; check spam too.`);
    setWait(RESEND_WAIT_SECONDS);
  }

  async function checkAgain() {
    setBusy(true);
    const fresh = await authClient.getSession({ query: { disableCookieCache: true } }).catch(() => null);
    setBusy(false);
    if (fresh?.data?.user.emailVerified) return window.location.replace(AFTER_CONFIRM_PATH);
    setNote("Not confirmed yet. Open the link in the email, then come back.");
  }

  async function startOver() {
    setBusy(true);
    await authClient.signOut().catch(() => undefined);
    window.location.assign(new URL("/sign-up", window.location.origin));
  }

  if (isPending) return <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-black/60">Checking your account…</p>;

  if (!email) {
    return (
      <div>
        <p className="text-sm leading-6 text-black/75">Sign in with the email you signed up with, and we will pick up where you left off.</p>
        <Link href="/sign-in" className={`${primary} mt-5`}><span>Sign in</span><ArrowRight className="size-4" /></Link>
      </div>
    );
  }

  return (
    <div data-testid="confirm-email">
      <div className="flex items-start gap-4">
        <span className="flex size-11 shrink-0 items-center justify-center border-2 border-[#090909] bg-[#090909] text-[#f4d44d]" aria-hidden="true"><MailCheck className="size-5" /></span>
        <div className="min-w-0">
          <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-black/60">Link sent to</p>
          <p className="mt-1 break-all font-mono text-base text-black">{email}</p>
        </div>
      </div>
      <ol className="mt-5 space-y-2 border-y-2 border-[#090909]/15 py-4 text-sm leading-6 text-black/80">
        <li><span className="mr-2 font-mono text-[11px] text-black/50">1</span>Open the email from Uncoil.</li>
        <li><span className="mr-2 font-mono text-[11px] text-black/50">2</span>Press <b className="font-medium text-black">Confirm email</b>. You land straight in setup.</li>
      </ol>
      <button type="button" onClick={() => void resend()} disabled={busy || wait > 0} className={`${primary} mt-5`}>
        <span>{wait > 0 ? `Send again in ${wait}s` : "Send the email again"}</span><ArrowRight className="size-4" />
      </button>
      <p role="status" aria-live="polite" className="mt-3 min-h-5 text-xs leading-5 text-black/75">{note}</p>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <button type="button" onClick={() => void checkAgain()} disabled={busy} className={quiet}>I have confirmed it</button>
        <button type="button" onClick={() => void startOver()} disabled={busy} className={quiet}>Wrong email? Start over</button>
      </div>
    </div>
  );
}
