import { convexClient } from "@convex-dev/better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";
import { organizationClient } from "better-auth/client/plugins";
import { ac, roles } from "convex/betterAuth/roles";
import { shortenBotCheckAddress } from "@/lib/bot-check-address";
import { sentinelOnDemand } from "@/lib/sentinel-on-demand";
import { DEMO_BASE_PATH } from "@/lib/demo/demo-config";
import { sessionFetch } from "@/lib/session-fetch";

const sentinel = sentinelOnDemand(async () => {
  if (!shortenBotCheckAddress()) return {};
  return import("@better-auth/infra/client").then(({ sentinelClient }) =>
    sentinelClient({
      identifyUrl: process.env.NEXT_PUBLIC_BETTER_AUTH_IDENTIFY_URL,
      autoSolveChallenge: true,
    }),
  );
});

/** Call from pages with a sign-in, sign-up or password form so the bot check is ready on submit. */
export const preloadBotCheck = sentinel.preload;

const embeddedDemo =
  typeof window !== "undefined" &&
  window.self !== window.top &&
  window.location.pathname.startsWith(DEMO_BASE_PATH);

export const authClient = createAuthClient({
  fetchOptions: { customFetchImpl: sessionFetch(typeof window === "undefined" ? undefined : window.location.hostname, embeddedDemo) },
  // Switching back to a tab used to re-ask the backend who is signed in. The Convex token
  // refresh and the cross-tab sign-out message already keep the session current.
  sessionOptions: { refetchOnWindowFocus: false },
  plugins: [
    organizationClient({ ac, roles }),
    sentinel,
    convexClient(),
  ],
});
