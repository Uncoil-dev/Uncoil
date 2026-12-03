import { convexClient } from "@convex-dev/better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";
import { organizationClient } from "better-auth/client/plugins";
import { ac, roles } from "convex/betterAuth/roles";
import { sentinelOnDemand } from "@/lib/sentinel-on-demand";

const sentinel = sentinelOnDemand(() =>
  import("@better-auth/infra/client").then(({ sentinelClient }) =>
    sentinelClient({
      identifyUrl: process.env.NEXT_PUBLIC_BETTER_AUTH_IDENTIFY_URL,
      autoSolveChallenge: true,
    }),
  ),
);

/** Call from pages with a sign-in, sign-up or password form so the bot check is ready on submit. */
export const preloadBotCheck = sentinel.preload;

export const authClient = createAuthClient({
  plugins: [
    organizationClient({ ac, roles }),
    sentinel,
    convexClient(),
  ],
});
