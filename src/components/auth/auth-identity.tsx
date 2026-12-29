"use client";

import { useEffect, useLayoutEffect, type ReactNode } from "react";
import { authClient } from "@/lib/auth-client";
import { initialIdentity } from "@/lib/project-gate-state";
import { dashboardCache } from "@/lib/client-cache";
import { clearPrefetchedSpans } from "@/components/dashboard/tracing/span-prefetch";

import { dropUnownedLists } from "@/lib/account-storage";
import { claimSetupFor } from "@/lib/onboarding-client-state";
import { announceIdentity, onOtherIdentity } from "@/lib/identity-tabs";
import { AuthIdentityContext, useAuthIdentity } from "./auth-identity-context";

export { useAuthIdentity };

export function AuthIdentityProvider({ children, initialToken }: { children: ReactNode; initialToken?: string | null }) {
  const { data, isPending, refetch } = authClient.useSession();
  const identity = data?.user ? `${data.user.id}:${data.session.activeOrganizationId ?? ""}` : isPending ? initialIdentity(initialToken) : null;
  // Layout effects run before the pages' own effects start their reads, so every read lands in this scope.
  // Signing out or switching account or organization drops what the previous identity loaded.
  useLayoutEffect(() => {
    if (isPending && identity === null) return;
    if (dashboardCache.stats().scope !== identity) clearPrefetchedSpans();
    dashboardCache.setScope(identity);
    if (!identity) return;
    dropUnownedLists();
    claimSetupFor(identity.split(":")[0]!);
  }, [identity, isPending]);
  // Tabs share one session, so a switch in one tab changes the workspace of all of them.
  useEffect(() => {
    if (isPending || !identity) return;
    announceIdentity(identity);
    return onOtherIdentity(identity, () => void refetch());
  }, [identity, isPending, refetch]);
  return <AuthIdentityContext.Provider key={identity ?? "signed-out"} value={identity}>{children}</AuthIdentityContext.Provider>;
}
