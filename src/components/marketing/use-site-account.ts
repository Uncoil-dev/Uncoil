"use client";

import { useSyncExternalStore } from "react";
import { appHref } from "@/lib/app-links";
import { authClient } from "@/lib/auth-client";
import { UNCOIL_REGIONS } from "@/lib/regions";
import { clearSignedInHint, readSignedInRegion, startSignOutHandoff } from "@/lib/signed-in-hint";

const noChange = () => () => {};

/**
 * Who is signed in, as the site menu needs it. On the cloud host that is the real session; on the
 * public site it is the cloud's signed-in hint, which names the region to send them back to.
 */
export function useSiteAccount() {
  const { data: session } = authClient.useSession();
  const hinted = useSyncExternalStore(noChange, () => readSignedInRegion(document.cookie), () => null);
  const region = session ? null : hinted;
  // A local site keeps links local instead of jumping to the live cloud.
  const cloud = region && process.env.NODE_ENV === "production" ? UNCOIL_REGIONS[region].origin : "";

  async function signOut() {
    if (session) {
      await authClient.signOut();
      window.location.assign(window.location.origin);
      return;
    }
    const code = startSignOutHandoff();
    clearSignedInHint();
    window.location.assign(new URL(`/sign-out#${code}`, cloud || window.location.origin).href);
  }

  return {
    signedIn: Boolean(session) || region !== null,
    dashboardHref: region ? `${cloud}/dashboard` : appHref("/dashboard"),
    signOut,
  };
}
