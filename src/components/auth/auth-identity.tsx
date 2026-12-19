"use client";

import { useLayoutEffect, type ReactNode } from "react";
import { authClient } from "@/lib/auth-client";
import { initialIdentity } from "@/lib/project-gate-state";
import { dashboardCache } from "@/lib/client-cache";
import { clearPrefetchedSpans } from "@/components/dashboard/tracing/span-prefetch";

import { AuthIdentityContext, useAuthIdentity } from "./auth-identity-context";

export { useAuthIdentity };

export function AuthIdentityProvider({ children, initialToken }: { children: ReactNode; initialToken?: string | null }) {
  const { data, isPending } = authClient.useSession();
  const identity = data?.user ? `${data.user.id}:${data.session.activeOrganizationId ?? ""}` : isPending ? initialIdentity(initialToken) : null;
  // Layout effects run before the pages' own effects start their reads, so every read lands in this scope.
  // Signing out or switching account or organization drops what the previous identity loaded.
  useLayoutEffect(() => {
    if (isPending && identity === null) return;
    if (dashboardCache.stats().scope !== identity) clearPrefetchedSpans();
    dashboardCache.setScope(identity);
  }, [identity, isPending]);
  return <AuthIdentityContext.Provider key={identity ?? "signed-out"} value={identity}>{children}</AuthIdentityContext.Provider>;
}

