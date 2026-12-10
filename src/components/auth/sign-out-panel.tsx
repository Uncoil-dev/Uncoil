"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { AuthFrame } from "@/components/auth/auth-frame";
import { authClient } from "@/lib/auth-client";
import { takeSignOutHandoff } from "@/lib/signed-in-hint";

const SITE = process.env.NEXT_PUBLIC_MARKETING_ORIGIN || "https://www.uncoil.dev";
const BUTTON = "active-press flex h-12 w-full items-center justify-between border-2 border-[#090909] bg-[#f4d44d] px-4 font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-[#090909] shadow-[5px_5px_0_0_#090909] transition-[transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:shadow-[7px_7px_0_0_#090909] disabled:opacity-60";

/**
 * "Sign out" on the public site lands here, because only the cloud host can end its own session.
 * When the public site's one-time code matches, it signs out at once and returns to the site;
 * anything else, such as a link from another site, asks first so nobody is signed out by a link.
 */
const noChange = () => () => {};

let handoff: boolean | undefined;
/** Read once per page load: taking the code also removes it. */
function fromPublicSite() {
  handoff ??= takeSignOutHandoff(window.location.hash.slice(1), document.cookie);
  return handoff;
}

type State = "idle" | "working" | "failed";

/** Ends the session, then returns to the site; on an error it stays here so the visitor can retry. */
async function signOutAndLeave(setState: (state: State) => void) {
  setState("working");
  const result = await authClient.signOut();
  if (result?.error) return setState("failed");
  window.location.replace(process.env.NODE_ENV === "production" ? SITE : window.location.origin);
}

export function SignOutPanel() {
  // null until the browser has been asked whether the public site sent this visitor.
  const auto = useSyncExternalStore(noChange, fromPublicSite, () => null);
  const [state, setState] = useState<State>("idle");
  const shown = state === "idle" && auto !== false ? "working" : state;

  useEffect(() => {
    if (auto) void signOutAndLeave(setState);
  }, [auto]);

  return (
    <AuthFrame
      next="sign-in"
      marks="access"
      title="Sign out of Uncoil"
      line={
        shown === "failed"
          ? "That didn't go through, so you are still signed in. Try again."
          : shown === "working"
            ? "Signing you out and taking you back to the site."
            : "You will need to sign in again to open your dashboard."
      }
      form={
        <button type="button" disabled={shown === "working"} onClick={() => void signOutAndLeave(setState)} className={BUTTON}>
          {shown === "working" ? "Signing out…" : shown === "failed" ? "Try again" : "Sign out"}
        </button>
      }
      aside={<h2 className="max-w-[14ch] text-balance font-pixel normal-case text-[clamp(2.4rem,4.2vw,4.5rem)] leading-[0.9] tracking-[-0.07em]">Your runs stay on the record.</h2>}
      asideLabel="Signing out"
    />
  );
}
