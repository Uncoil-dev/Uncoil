import { convexClient } from "@convex-dev/better-auth/client/plugins";
import { sentinelClient } from "@better-auth/infra/client";
import { createAuthClient } from "better-auth/react";
import { organizationClient } from "better-auth/client/plugins";
import { ac, roles } from "convex/betterAuth/roles";
import { sessionFetch } from "@/lib/session-fetch";

export const authClient = createAuthClient({
  fetchOptions: { customFetchImpl: sessionFetch(typeof window === "undefined" ? undefined : window.location.hostname) },
  // Switching back to a tab used to re-ask the backend who is signed in. The Convex token
  // refresh and the cross-tab sign-out message already keep the session current.
  sessionOptions: { refetchOnWindowFocus: false },
  plugins: [
    organizationClient({ ac, roles }),
    sentinelClient({
      identifyUrl: process.env.NEXT_PUBLIC_BETTER_AUTH_IDENTIFY_URL,
      autoSolveChallenge: true,
    }),
    convexClient(),
  ],
});
