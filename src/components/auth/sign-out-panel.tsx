"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { AuthFrame } from "@/components/auth/auth-frame";
import { authClient } from "@/lib/auth-client";
import { hintCookieDomain } from "@/lib/signed-in-hint";

const SITE = process.env.NEXT_PUBLIC_MARKETING_ORIGIN || "https://www.uncoil.dev";
const BUTTON = "active-press flex h-12 w-full items-center justify-between border-2 border-[#090909] bg-[#f4d44d] px-4 font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-[#090909] shadow-[5px_5px_0_0_#090909] transition-[transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:shadow-[7px_7px_0_0_#090909] disabled:opacity-60";

/**
 * "Sign out" on the public site lands here, because only the cloud host can end its own session.
 * Coming from an Uncoil page it signs out at once and returns to the site; a link from anywhere
 * else asks first, so another site cannot sign people out just by linking here.
 */
const noChange = () => () => {};

function cameFromUncoil() {
  try {
    const from = document.referrer ? new URL(document.referrer).hostname : "";
    return Boolean(from && (from === window.location.hostname || hintCookieDomain(from)));
  } catch {
    return false;
  }
}

async function signOutAndLeave() {
  await authClient.signOut();
  window.location.replace(process.env.NODE_ENV === "production" ? SITE : window.location.origin);
}

export function SignOutPanel() {
  // null until the browser has said where the visitor came from.
  const trusted = useSyncExternalStore(noChange, cameFromUncoil, () => null);
  const [clicked, setClicked] = useState(false);
  const state = trusted === false && !clicked ? "ask" : "working";

  useEffect(() => {
    if (trusted) void signOutAndLeave();
  }, [trusted]);

  return (
    <AuthFrame
      next="sign-in"
      marks="access"
      title="Sign out of Uncoil"
      line={state === "ask" ? "You will need to sign in again to open your dashboard." : "Signing you out and taking you back to the site."}
      form={
        <button type="button" disabled={state === "working"} onClick={() => {
            setClicked(true);
            void signOutAndLeave();
          }} className={BUTTON}>
          {state === "working" ? "Signing out…" : "Sign out"}
        </button>
      }
      aside={<h2 className="max-w-[14ch] text-balance font-pixel normal-case text-[clamp(2.4rem,4.2vw,4.5rem)] leading-[0.9] tracking-[-0.07em]">Your runs stay on the record.</h2>}
      asideLabel="Signing out"
    />
  );
}
