"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { type FormEvent, useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, Eye, EyeOff } from "lucide-react";
import { authClient, preloadBotCheck } from "@/lib/auth-client";
import { safeRelativePath, parseEntryIntent } from "@/lib/navigation-context";
import type { RecoveryStage } from "./recovery-steps";

const PRIMARY = "active-press flex h-12 w-full items-center justify-between border-2 border-[#090909] bg-[#f4d44d] px-4 font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-[#090909] shadow-[5px_5px_0_0_#090909] transition-[transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:shadow-[7px_7px_0_0_#090909] disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:translate-y-0 disabled:hover:shadow-[5px_5px_0_0_#090909]";
const SECONDARY = "active-press flex h-12 w-full items-center justify-center border-2 border-[#090909] font-mono text-[11px] uppercase tracking-[0.14em] text-[#090909] transition-colors hover:bg-[#090909] hover:text-[#eceae3]";
const HEADING = "font-pixel text-4xl leading-none tracking-[-0.06em]";
const LEAD = "mt-3 text-sm leading-6 text-black/65";

type Props = {
  stage: RecoveryStage;
  /** The email a link was just sent to, shown back on the sent screen. */
  sentTo: string | null;
  onSent: (email: string | null) => void;
};

export function PasswordRecoveryForm({ stage, sentTo, onSent }: Props) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const token = searchParams.get("token");
  const returnPath = safeRelativePath(searchParams.get("redirect_url"), "/dashboard");
  const intent = parseEntryIntent(searchParams.get("intent"));
  const [email, setEmail] = useState(sentTo ?? "");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [show, setShow] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => preloadBotCheck(), []);
  const signInHref = `/sign-in?redirect_url=${encodeURIComponent(returnPath)}${intent ? `&intent=${intent}` : ""}`;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError("");

    if (stage === "request") {
      const resetPath = new URL("/reset-password", window.location.origin);
      resetPath.searchParams.set("redirect_url", returnPath);
      if (intent) resetPath.searchParams.set("intent", intent);
      const result = await authClient.requestPasswordReset({ email: email.trim(), redirectTo: resetPath.toString() });
      setPending(false);
      if (result.error) return setError(result.error.message || "We could not send the reset email.");
      onSent(email.trim());
      return;
    }

    if (!token) {
      setPending(false);
      return setError("This reset link is invalid or has expired.");
    }
    if (password !== confirmPassword) {
      setPending(false);
      return setError("The passwords do not match.");
    }
    const result = await authClient.resetPassword({ newPassword: password, token });
    setPending(false);
    if (result.error) return setError(result.error.message || "We could not reset your password.");
    const signIn = new URL("/sign-in", window.location.origin);
    signIn.searchParams.set("reset", "success");
    signIn.searchParams.set("redirect_url", returnPath);
    if (intent) signIn.searchParams.set("intent", intent);
    router.push(`${signIn.pathname}${signIn.search}`);
  }

  if (stage === "sent") {
    return (
      <div>
        <h2 className={HEADING}>Check your inbox</h2>
        <p className={LEAD}>If an account exists for this email, the reset link is on its way. Look in spam if it is not there in a minute.</p>
        <p className="mt-6 border-l-4 border-[#090909] pl-3"><span className="block font-mono text-[11px] uppercase tracking-[0.13em] text-black/60">Sent to</span><span className="mt-1 block break-all font-mono text-base">{sentTo}</span></p>
        <div className="mt-7 grid gap-3">
          <Link href={signInHref} className={PRIMARY}><span>Back to sign in</span><ArrowRight className="size-4" aria-hidden="true" /></Link>
          <button type="button" onClick={() => onSent(null)} className={SECONDARY}>Use a different email</button>
        </div>
      </div>
    );
  }

  if (stage === "expired") {
    return (
      <div>
        <h2 className={HEADING}>Link expired</h2>
        <p className={LEAD}>This reset link was already used or is more than an hour old. Ask for a new one; it only takes your email.</p>
        <div className="mt-7 grid gap-3">
          <Link href={`/forgot-password?redirect_url=${encodeURIComponent(returnPath)}${intent ? `&intent=${intent}` : ""}`} className={PRIMARY}><span>Send a new link</span><ArrowRight className="size-4" aria-hidden="true" /></Link>
          <Link href={signInHref} className={SECONDARY}>Back to sign in</Link>
        </div>
      </div>
    );
  }

  const request = stage === "request";
  const longEnough = password.length >= 8;
  const matches = longEnough && password === confirmPassword;

  return (
    <div>
      <h2 className={HEADING}>{request ? "Forgot your password?" : "Pick a new password"}</h2>
      <p className={LEAD}>{request ? "Type the email you sign in with and we will send you a reset link." : "Use at least 8 characters. You will sign in with it next."}</p>
      <form onSubmit={submit} className="mt-7 space-y-4">
        {request ? (
          <AuthInput id="recovery-email" label="Email address" type="email" value={email} onChange={setEmail} autoComplete="email" />
        ) : (
          <>
            <AuthInput id="recovery-new-password" label="New password" type={show ? "text" : "password"} value={password} onChange={setPassword} autoComplete="new-password" minLength={8} toggle={{ shown: show, onToggle: () => setShow((v) => !v) }} />
            <AuthInput id="recovery-confirm-password" label="Type it again" type={show ? "text" : "password"} value={confirmPassword} onChange={setConfirmPassword} autoComplete="new-password" minLength={8} />
            <ul className="flex flex-wrap gap-x-5 gap-y-1 font-mono text-[11px] uppercase tracking-[0.1em]" aria-live="polite">
              <Check ok={longEnough}>8+ characters</Check>
              <Check ok={matches}>Both match</Check>
            </ul>
          </>
        )}
        {error ? <p role="alert" className="flex items-start gap-3 bg-[#090909] p-3 text-sm leading-5 text-[#eceae3]"><span className="mt-1.5 inline-block size-2 shrink-0 bg-[#f4d44d]" aria-hidden="true" />{error}</p> : null}
        <button disabled={pending || (request ? !email.trim() : !longEnough || confirmPassword.length < 8)} className={`${PRIMARY} mt-2`}>
          <span>{pending ? "Working…" : request ? "Send reset link" : "Save new password"}</span><ArrowRight className="size-4" aria-hidden="true" />
        </button>
      </form>
      <Link href={signInHref} className="active-press mt-6 inline-flex min-h-11 items-center gap-2 font-mono text-[11px] uppercase tracking-[0.12em] text-black/65 hover:text-black"><ArrowLeft className="size-3.5" aria-hidden="true" /> Back to sign in</Link>
    </div>
  );
}

function Check({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return (
    <li data-ok={ok || undefined} className={`flex items-center gap-2 ${ok ? "text-black" : "text-black/45"}`}>
      <span className={`inline-block size-2.5 border-2 border-[#090909] ${ok ? "bg-[#090909]" : "bg-transparent opacity-40"}`} aria-hidden="true" />
      {children}
      <span className="sr-only">{ok ? "(done)" : "(not yet)"}</span>
    </li>
  );
}

function AuthInput({ id, label, type, value, onChange, autoComplete, minLength, toggle }: { id: string; label: string; type: string; value: string; onChange: (value: string) => void; autoComplete: string; minLength?: number; toggle?: { shown: boolean; onToggle: () => void } }) {
  return (
    <div>
      <label htmlFor={id} className="font-mono uppercase tracking-[0.13em]">{label}</label>
      <div className="relative mt-2">
        <input id={id} required minLength={minLength} maxLength={128} type={type} value={value} onChange={(event) => onChange(event.target.value)} autoComplete={autoComplete} className={`h-12 w-full border-2 border-[#090909]/40 bg-white px-3 text-black outline-none transition-colors focus:border-[#090909] ${toggle ? "pr-12" : ""}`} />
        {toggle ? (
          <button type="button" onClick={toggle.onToggle} className="active-press absolute inset-y-0 right-0 flex w-12 items-center justify-center text-black/60 hover:text-black" aria-label={toggle.shown ? "Hide passwords" : "Show passwords"}>
            {toggle.shown ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
          </button>
        ) : null}
      </div>
    </div>
  );
}
