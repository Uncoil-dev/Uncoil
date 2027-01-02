"use client";

import { siteHref } from "@/lib/app-links";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { ArrowRight, Eye, EyeOff, KeyRound } from "lucide-react";
import { authClient, preloadBotCheck } from "@/lib/auth-client";
import { arrivalNote, friendlyAuthError } from "@/lib/auth-errors";
import { MIN_PASSWORD_LENGTH } from "@/lib/password-rule";
import { captureAnalytics } from "@/lib/analytics";
import { startSignUpCheck } from "@/lib/sign-up-check";
import { checkEmailPath } from "@/components/auth/confirm-email";
import { EmailFullNote } from "@/components/auth/email-full-note";
import { parseEntryIntent, safeRelativePath, withAuthContext } from "@/lib/navigation-context";

/** What went wrong on the way back from a company sign-in (SAML), by the reason the server sends. */
const SSO_PROBLEMS: Record<string, string> = {
  not_set_up: "Company sign-in is not set up for that email domain. Sign in another way, or ask your workspace admin.",
  link_needed: "You already have an Uncoil account with this email. Sign in the usual way, open Organization settings and press Link company sign-in.",
  removed: "You are no longer in your company's workspace. Ask one of its admins for a new invitation.",
  workspace_full: "Your company's workspace has no free seats. Ask one of its admins to make room.",
  no_email: "Your identity provider did not send an email address. Ask your admin to add an email attribute.",
  expired: "That sign-in link expired. Try company sign-in again.",
  failed: "Company sign-in failed. Try again, or ask your admin to check the setup.",
};

/**
 * Where a visitor who already has a session is sent. Email sign-up starts a session before the
 * address is confirmed, so on the sign-up page an unconfirmed account goes to the check-email
 * page, which keeps `appPath` for afterwards; otherwise this redirect could beat the form's own
 * move there and drop a new user into onboarding, where creating a project is refused until the
 * email is confirmed. Sign-in keeps sending everyone into the app, which handles older unconfirmed
 * accounts itself.
 */
export function signedInDestination(user: { emailVerified?: boolean | null }, appPath: string, mode: "sign-in" | "sign-up") {
  return mode === "sign-up" && user.emailVerified === false ? checkEmailPath(appPath) : appPath;
}

/** Where a new account starts. The empty dashboard has nothing to show it, so it goes to setup; a page someone asked for by name is kept. */
export function newAccountPath(path: string) {
  return path.split(/[?#]/)[0] === "/dashboard" ? "/onboarding" : path;
}

/**
 * What was typed before the visitor pressed the link to the other form, so nobody types it twice.
 * It holds a password: keep it in this variable only, never in the address, storage or a log.
 * The next form empties it as soon as it opens, and a page load forgets it.
 */
let typedOnOtherForm = { email: "", password: "" };

/** `titled={false}` leaves the heading to the page around the form. */
export function BetterAuthForm({ mode, titled = true }: { mode: "sign-in" | "sign-up"; titled?: boolean }) {
  const searchParams = useSearchParams();
  const [name, setName] = useState("");
  const [email, setEmail] = useState(() => typedOnOtherForm.email);
  const [password, setPassword] = useState(() => typedOnOtherForm.password);
  useEffect(() => {
    typedOnOtherForm = { email: "", password: "" };
  }, []);
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState(() => SSO_PROBLEMS[searchParams.get("sso") ?? ""] ?? "");
  const [pending, setPending] = useState(false);
  const arrival = mode === "sign-in" ? arrivalNote(searchParams) : "";
  const minLength = mode === "sign-up" ? MIN_PASSWORD_LENGTH : 8;
  const [ssoOpen, setSsoOpen] = useState(false);
  const requestedPath = searchParams.get("redirect") || searchParams.get("redirect_url");
  const askedPath = safeRelativePath(requestedPath, "/dashboard");
  const callbackPath = mode === "sign-up" ? newAccountPath(askedPath) : askedPath;
  // The page the person asked for, with the choice they made on the way here.
  const destination = withAuthContext(callbackPath, parseEntryIntent(searchParams.get("intent")));

  // Already signed in (the login cookie lasts 30 days): skip the form and go straight in.
  const { data: session } = authClient.useSession();
  const signedInPath = session?.user ? signedInDestination(session.user, destination, mode) : null;
  useEffect(() => preloadBotCheck(), []);
  // Cloudflare's check for email sign-ups. The box stays empty unless Cloudflare wants a click.
  const checkBox = useRef<HTMLDivElement>(null);
  const check = useRef<ReturnType<typeof startSignUpCheck> | null>(null);
  const [checkShown, setCheckShown] = useState(false);
  useEffect(() => {
    const siteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
    if (mode !== "sign-up" || !siteKey || !checkBox.current) return;
    const started = startSignUpCheck(siteKey, checkBox.current, () => setCheckShown(true));
    check.current = started;
    return () => {
      check.current = null;
      started.stop();
    };
  }, [mode]);
  useEffect(() => {
    if (signedInPath) window.location.replace(signedInPath);
  }, [signedInPath]);

  function absolute(path: string) {
    return new URL(path, window.location.origin).toString();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError("");
    // Reached through the sign-in handoff, so the app starts with the new session.
    const handoff = new URL("/auth/callback", window.location.origin);
    handoff.searchParams.set("redirect_url", destination);
    try {
      if (mode === "sign-up") {
        // The link in the confirmation email goes through the same handoff.
        const botCheck = check.current;
        const token = await botCheck?.token();
        const result = await authClient.signUp.email({
          name: name.trim(), email: email.trim(), password, callbackURL: handoff.href,
          ...(token ? { fetchOptions: { headers: { "x-captcha-response": token } } } : {}),
          // A token works once, so another try needs a new one.
        }).finally(() => botCheck?.reset());
        if (result.error) return setError(friendlyAuthError(result.error));
        captureAnalytics("sign_up", { method: "email" });
        if (!result.data?.user.emailVerified) return window.location.assign(new URL(checkEmailPath(destination), window.location.origin));
      } else {
        const result = await authClient.signIn.email({ email: email.trim(), password, callbackURL: absolute(callbackPath) });
        if (result.error) return setError(friendlyAuthError(result.error));
      }
      window.location.assign(handoff.href);
    } catch (submissionError) {
      setError(friendlyAuthError(submissionError));
    } finally {
      setPending(false);
    }
  }

  /** Company sign-in: the work email's domain picks the workspace's identity provider. */
  function startSso() {
    if (!email.trim()) return;
    const start = new URL("/api/sso/saml/start", window.location.origin);
    start.searchParams.set("email", email.trim());
    window.location.assign(start);
  }

  async function continueWith(provider: "google" | "github") {
    setPending(true);
    setError("");
    // Give the Better Auth/Convex clients a chance to observe the OAuth
    // session before protected destinations such as billing are rendered.
    const authCallbackPath = `/auth/callback?redirect_url=${encodeURIComponent(callbackPath)}`;
    const newAccountCallbackPath = `/auth/callback?redirect_url=${encodeURIComponent(newAccountPath(callbackPath))}`;
    const result = await authClient.signIn.social({
      provider,
      callbackURL: absolute(authCallbackPath),
      errorCallbackURL: absolute("/auth/error"),
      newUserCallbackURL: absolute(newAccountCallbackPath),
    });
    if (result.error) {
      setPending(false);
      setError(friendlyAuthError(result.error, `${provider === "github" ? "GitHub" : "Google"} sign-in failed. Try again.`));
    }
  }

  if (signedInPath) return null;

  return (
    <div>
      {arrival && !error ? <p role="status" className="mb-5 border-l-4 border-[#090909] bg-white p-3 text-sm leading-6 text-black laptop:mb-3">{arrival}</p> : null}
      {titled ? (
        <>
          <h2 className="font-pixel text-4xl leading-none tracking-[-0.06em]">{mode === "sign-up" ? "Start debugging agents." : "Welcome back."}</h2>
          <p className="mt-3 text-sm leading-6 text-black/65">{mode === "sign-up" ? "Free to start. Your first trace takes about five minutes." : "Your traces are right where you left them."}</p>
        </>
      ) : null}

      <div className={`${titled ? "mt-7" : ""} grid gap-2 sm:grid-cols-[auto_auto_auto]`}>
        <SocialButton label="GitHub" disabled={pending} onClick={() => void continueWith("github")} icon={<GitHubMark />} />
        <SocialButton label="Google" disabled={pending} onClick={() => void continueWith("google")} icon={<GoogleMark />} />
        <SocialButton label="SSO / SAML" disabled={pending} onClick={() => email.trim() ? startSso() : setSsoOpen(true)} icon={<KeyRound className="size-4" />} />
      </div>
      {ssoOpen ? <form onSubmit={(event) => { event.preventDefault(); startSso(); }} className="mt-3 flex gap-2" aria-label="Company sign-in">
        <input autoFocus required type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@yourcompany.com" aria-label="Work email" className="h-12 min-w-0 flex-1 border-2 border-[#090909] bg-white px-3 text-sm text-black outline-none" />
        <button className="active-press h-12 shrink-0 border-2 border-[#090909] bg-[#090909] px-4 font-mono text-[10px] uppercase tracking-[0.12em] text-[#eceae3]">Continue</button>
      </form> : null}

      <div className="my-6 flex items-center gap-3 font-mono laptop:my-3 text-[10px] uppercase tracking-[0.16em] text-black/60"><span className="h-0.5 flex-1 bg-[#090909]/20" />or with email<span className="h-0.5 flex-1 bg-[#090909]/20" /></div>

      {mode === "sign-up" ? <EmailFullNote on="signUp" /> : null}

      <form onSubmit={submit} className="space-y-4 laptop:space-y-2.5">
        {mode === "sign-up" ? <Field label="Full name" value={name} onChange={setName} autoComplete="name" /> : null}
        <Field label="Email address" value={email} onChange={setEmail} type="email" autoComplete="email" />
        <div className="relative">
          <div className="flex items-center justify-between">
            <label htmlFor="auth-password" className="font-mono text-[10px] uppercase tracking-[0.16em]">Password</label>
            {mode === "sign-in" ? <Link href="/forgot-password" className="font-mono text-[10px] uppercase tracking-[0.1em] text-black/65 underline underline-offset-4 hover:text-black">Forgot password?</Link> : null}
          </div>
          <div className="relative mt-2 laptop:mt-1">
            <input id="auth-password" required minLength={minLength} maxLength={128} value={password} onChange={(event) => setPassword(event.target.value)} type={showPassword ? "text" : "password"} autoComplete={mode === "sign-up" ? "new-password" : "current-password"} className="h-12 w-full border-2 border-[#090909] bg-white px-3 pr-12 text-sm text-black outline-none laptop:h-10" />
            <button type="button" onClick={() => setShowPassword((value) => !value)} className="active-press absolute inset-y-0 right-0 flex w-12 items-center justify-center text-black/55 hover:text-black" aria-label={showPassword ? "Hide password" : "Show password"}>{showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}</button>
          </div>
          {mode === "sign-up" ? <p className="mt-2 font-mono text-[10px] uppercase tracking-[0.1em] text-black/65 laptop:absolute laptop:right-0 laptop:top-0 laptop:mt-0">{MIN_PASSWORD_LENGTH} characters or more</p> : null}
        </div>

        {error ? <p role="alert" aria-live="polite" className="flex gap-2.5 border-2 border-[#090909] bg-white p-3 text-xs leading-5 text-black"><span className="mt-1 size-2 shrink-0 bg-[#090909]" aria-hidden="true" />{error}</p> : null}

        {mode === "sign-up" ? <div ref={checkBox} className={checkShown ? "" : "h-0 overflow-hidden"} style={checkShown ? undefined : { margin: 0 }} /> : null}

        <button className="flex h-12 w-full items-center laptop:h-11 justify-between border-2 border-[#090909] bg-[#f4d44d] px-4 font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-black shadow-[5px_5px_0_0_#090909] transition-[transform,box-shadow] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] enabled:hover:-translate-x-0.5 enabled:hover:-translate-y-0.5 enabled:hover:shadow-[7px_7px_0_0_#090909] enabled:active:translate-x-0 enabled:active:translate-y-0 enabled:active:shadow-[3px_3px_0_0_#090909] disabled:cursor-not-allowed disabled:opacity-60 disabled:shadow-none" disabled={pending || !email.trim() || password.length < minLength || (mode === "sign-up" && !name.trim())}>
          <span>{pending ? "Connecting…" : mode === "sign-up" ? "Create account" : "Sign in"}</span><ArrowRight className="size-4" />
        </button>
      </form>

      <p className="mt-6 text-center text-sm laptop:mt-4 text-black/65">
        {mode === "sign-up" ? "Already have an account? " : "New to Uncoil? "}
        <Link className="font-medium text-black underline underline-offset-4" onNavigate={() => { typedOnOtherForm = { email, password }; }} href={`${mode === "sign-up" ? "/sign-in" : "/sign-up"}?redirect_url=${encodeURIComponent(callbackPath)}`}>{mode === "sign-up" ? "Sign in" : "Create one"}</Link>
      </p>
      {mode === "sign-up" ? <p className="mt-4 text-center text-[10px] leading-5 text-black/55 laptop:mt-1">By continuing, you agree to our <Link href={siteHref("/terms")} className="underline underline-offset-2">Terms</Link> and <Link href={siteHref("/privacy")} className="underline underline-offset-2">Privacy Policy</Link>.</p> : null}
    </div>
  );
}

function SocialButton({ label, icon, disabled, onClick }: { label: string; icon: React.ReactNode; disabled: boolean; onClick: () => void }) {
  return <button type="button" aria-label={`Continue with ${label}`} disabled={disabled} onClick={onClick} className="active-press flex h-12 items-center justify-center gap-3 whitespace-nowrap border-2 px-1 sm:gap-2 laptop:h-10 border-[#090909] bg-white font-mono text-[10px] uppercase tracking-[0.12em] lg:max-xl:tracking-[0.04em] transition-colors enabled:hover:bg-[#090909] enabled:hover:text-[#eceae3] disabled:opacity-50">{icon} {label}</button>;
}

function GoogleMark() {
  return <svg className="size-4" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M21.6 12.23c0-.71-.06-1.4-.18-2.07H12v3.92h5.38a4.6 4.6 0 0 1-2 3.02v2.54h3.24c1.9-1.75 2.98-4.33 2.98-7.41Z"/><path fill="currentColor" opacity=".72" d="M12 22c2.7 0 4.98-.9 6.63-2.36l-3.24-2.54c-.9.6-2.05.96-3.39.96-2.61 0-4.82-1.76-5.61-4.13H3.04v2.62A10 10 0 0 0 12 22Z"/><path fill="currentColor" opacity=".5" d="M6.39 13.93A6 6 0 0 1 6.08 12c0-.67.12-1.32.31-1.93V7.45H3.04A10 10 0 0 0 2 12c0 1.64.39 3.2 1.04 4.55l3.35-2.62Z"/><path fill="currentColor" opacity=".86" d="M12 5.94c1.47 0 2.79.5 3.82 1.5l2.87-2.87A9.62 9.62 0 0 0 12 2a10 10 0 0 0-8.96 5.45l3.35 2.62C7.18 7.7 9.39 5.94 12 5.94Z"/></svg>;
}

function GitHubMark() {
  return <svg className="size-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2C6.48 2 2 6.58 2 12.23c0 4.52 2.87 8.35 6.84 9.7.5.1.68-.22.68-.49 0-.24-.01-1.05-.02-1.9-2.78.62-3.37-1.2-3.37-1.2-.45-1.18-1.11-1.49-1.11-1.49-.91-.63.07-.62.07-.62 1 .08 1.53 1.06 1.53 1.06.9 1.57 2.35 1.12 2.92.86.09-.67.35-1.12.64-1.38-2.22-.26-4.56-1.14-4.56-5.06 0-1.12.39-2.03 1.03-2.75-.1-.26-.45-1.3.1-2.71 0 0 .84-.28 2.75 1.05A9.36 9.36 0 0 1 12 6.96c.85 0 1.7.12 2.5.34 1.9-1.33 2.74-1.05 2.74-1.05.55 1.41.2 2.45.1 2.71.64.72 1.03 1.63 1.03 2.75 0 3.93-2.34 4.8-4.57 5.05.36.32.68.94.68 1.89 0 1.37-.01 2.47-.01 2.8 0 .27.18.59.69.49A10.22 10.22 0 0 0 22 12.23C22 6.58 17.52 2 12 2Z" /></svg>;
}

function Field({ label, value, onChange, type = "text", autoComplete }: { label: string; value: string; onChange: (value: string) => void; type?: string; autoComplete: string }) {
  const id = `auth-${label.toLowerCase().replaceAll(" ", "-")}`;
  return <div><label htmlFor={id} className="font-mono text-[10px] uppercase tracking-[0.16em] laptop:block laptop:leading-4">{label}</label><input id={id} required value={value} onChange={(event) => onChange(event.target.value)} type={type} autoComplete={autoComplete} className="mt-2 h-12 w-full border-2 border-[#090909] bg-white px-3 text-sm text-black outline-none laptop:mt-1 laptop:h-10" /></div>;
}
