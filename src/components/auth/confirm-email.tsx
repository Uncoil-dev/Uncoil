"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { ArrowRight, MailCheck } from "lucide-react";
import { authClient } from "@/lib/auth-client";
import { EmailFullNote } from "@/components/auth/email-full-note";
import { withKeptRun } from "@/lib/kept-run-storage";
import { friendlyAuthError } from "@/lib/auth-errors";
import { EMAIL_CHECK_LIMIT_MS, emailCheckDelay, readEmailConfirmation } from "@/lib/email-confirmation";
import { safeRelativePath } from "@/lib/navigation-context";

export const CHECK_EMAIL_PATH = "/sign-up/check-email";
const RESEND_WAIT_SECONDS = 30;
const SETUP_PATH = "/onboarding";

const withDestination = (path: string, destination: string) => `${path}?redirect_url=${encodeURIComponent(destination)}`;

/** The check-email page, holding the page the person was on their way to. Setup is where it leads anyway. */
export const checkEmailPath = (destination: string) => (destination === SETUP_PATH ? CHECK_EMAIL_PATH : withDestination(CHECK_EMAIL_PATH, destination));

/** Where a confirmed email lands: the sign-in handoff, then the page the person asked for. */
export const afterConfirmPath = (destination: string) => withDestination("/auth/callback", destination);

const primary = "flex h-12 w-full items-center justify-between border-2 border-[#090909] bg-[#f4d44d] px-4 font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-black shadow-[5px_5px_0_0_#090909] transition-[transform,box-shadow] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] enabled:hover:-translate-x-0.5 enabled:hover:-translate-y-0.5 enabled:hover:shadow-[7px_7px_0_0_#090909] disabled:cursor-not-allowed disabled:opacity-60 disabled:shadow-none";
const quiet = "font-mono text-[10px] uppercase tracking-[0.12em] text-black/70 underline underline-offset-4 hover:text-black disabled:opacity-50";

/** Asks whether the email is confirmed now, and leaves the page when it is. */
async function checkNow(afterConfirm: string) {
  const answer = await readEmailConfirmation(() => authClient.getSession({ query: { disableCookieCache: true } }));
  if (answer.state === "confirmed") window.location.replace(afterConfirm);
  return answer;
}

/**
 * Shown after an email sign-up, and to anyone signed in whose email is not confirmed yet: the address
 * the link went to, a way to send it again, and a way to start over with another address.
 */
export function ConfirmEmail() {
  // Setup, unless sign-up was a stop on the way to checkout, a terminal sign-in or another page of ours.
  const destination = safeRelativePath(useSearchParams().get("redirect_url"), SETUP_PATH);
  const afterConfirm = afterConfirmPath(destination);
  const toSetup = destination.split(/[?#]/)[0] === SETUP_PATH;
  const { data: session, isPending, error: sessionError, refetch } = authClient.useSession();
  const email = session?.user.email ?? "";
  const [wait, setWait] = useState(0);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  // Why the last check got no answer, or empty when the server answered.
  const [unreachable, setUnreachable] = useState("");

  useEffect(() => {
    if (wait <= 0) return;
    const timer = window.setTimeout(() => setWait((left) => left - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [wait]);

  // Confirmed in another tab or already confirmed: carry on.
  useEffect(() => {
    if (session?.user.emailVerified) window.location.replace(afterConfirm);
  }, [session?.user.emailVerified, afterConfirm]);

  // The link is often opened on a phone, so this page keeps asking while it is in view, and
  // asks at once when the person comes back to it or the connection returns.
  useEffect(() => {
    if (!email || session?.user.emailVerified) return;
    const startedAt = Date.now();
    let timer = 0;
    let stopped = false;
    let checking = false;
    async function look() {
      window.clearTimeout(timer);
      if (stopped || checking || document.visibilityState === "hidden") return;
      checking = true;
      const answer = await checkNow(afterConfirm);
      checking = false;
      if (stopped) return;
      setUnreachable(answer.state === "unreachable" ? answer.message : "");
      const waited = Date.now() - startedAt;
      // Signed out here or in another tab: with the session read again, this page offers to sign in.
      if (answer.state === "signed-out") return void refetch();
      if (answer.state === "confirmed" || waited > EMAIL_CHECK_LIMIT_MS) return;
      timer = window.setTimeout(look, emailCheckDelay(waited));
    }
    timer = window.setTimeout(look, emailCheckDelay(0));
    document.addEventListener("visibilitychange", look);
    window.addEventListener("online", look);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", look);
      window.removeEventListener("online", look);
    };
  }, [email, session?.user.emailVerified, afterConfirm, refetch]);

  async function resend() {
    setBusy(true);
    const result = await authClient
      .sendVerificationEmail({ email, callbackURL: new URL(afterConfirm, window.location.origin).href })
      .catch((error: unknown) => ({ error }));
    setBusy(false);
    if (result.error) return setNote(friendlyAuthError(result.error, "We could not send the email. Try again in a minute."));
    setNote(`Sent again to ${email}. It can take a minute; check spam too.`);
    setWait(RESEND_WAIT_SECONDS);
  }

  async function checkAgain() {
    setBusy(true);
    const answer = await checkNow(afterConfirm);
    if (answer.state === "signed-out") await refetch();
    setBusy(false);
    setUnreachable(answer.state === "unreachable" ? answer.message : "");
    setNote(answer.state === "waiting" ? "Not confirmed yet. Open the link in the newest email from us; check spam too." : "");
  }

  async function startOver() {
    setBusy(true);
    await withKeptRun(() => authClient.signOut().catch(() => undefined));
    window.location.assign(new URL(toSetup ? "/sign-up" : withDestination("/sign-up", destination), window.location.origin));
  }

  if (isPending) return <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-black/60">Checking your account…</p>;

  if (!email && sessionError) {
    return (
      <div>
        <p role="alert" className="text-sm leading-6 text-black/75">{friendlyAuthError(sessionError)}</p>
        <button type="button" onClick={() => window.location.reload()} className={`${primary} mt-5`}><span>Try again</span><ArrowRight className="size-4" /></button>
      </div>
    );
  }

  if (!email) {
    return (
      <div>
        <p className="text-sm leading-6 text-black/75">Sign in with the email you signed up with, and we will pick up where you left off.</p>
        <Link href={toSetup ? "/sign-in" : withDestination("/sign-in", destination)} className={`${primary} mt-5`}><span>Sign in</span><ArrowRight className="size-4" /></Link>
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
        <li><span className="mr-2 font-mono text-[11px] text-black/50">2</span>Press <b className="font-medium text-black">Confirm email</b>, on any device. This page then {toSetup ? "opens setup" : "carries on where you left off"} by itself.</li>
      </ol>
      <EmailFullNote on="waiting" />
      <button type="button" onClick={() => void resend()} disabled={busy || wait > 0} className={`${primary} mt-5`}>
        <span>{wait > 0 ? `Send again in ${wait}s` : "Send the email again"}</span><ArrowRight className="size-4" />
      </button>
      <p role="status" aria-live="polite" className="mt-3 min-h-5 text-xs leading-5 text-black/75">{unreachable || note}</p>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <button type="button" onClick={() => void checkAgain()} disabled={busy} className={quiet}>I have confirmed it</button>
        <button type="button" onClick={() => void startOver()} disabled={busy} className={quiet}>Wrong email? Start over</button>
      </div>
    </div>
  );
}
