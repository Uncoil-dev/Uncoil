import { CONSENT_EVENT, readConsent } from "./src/lib/consent";
import { posthogPrivacyConfig } from "./src/lib/posthog-privacy";
import { createLazyAnalyticsLifecycle } from "./src/lib/analytics-lifecycle";

const projectToken = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN;
const host = process.env.NEXT_PUBLIC_POSTHOG_HOST;

if (!projectToken || !host) {
  if (process.env.NODE_ENV === "development") {
    const missingVariable = !projectToken
      ? "NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN"
      : "NEXT_PUBLIC_POSTHOG_HOST";

    throw new Error(
      `${missingVariable} variable required by PostHog is missing or un-configured, this causes events to be silently missed. This error stops appearing once ${missingVariable} is configured`,
    );
  }
}

if (typeof window !== "undefined" && projectToken && host) {
  // posthog-js is ~300 KB, so it is only downloaded once analytics consent is
  // given: at idle time for a stored choice, or when the choice is made.
  const lifecycle = createLazyAnalyticsLifecycle(async () => {
    const posthog = (await import("posthog-js")).default;
    return {
      initialize: () => posthog.init(projectToken, { ...posthogPrivacyConfig(() => window.location), api_host: host, defaults: "2026-01-30", capture_exceptions: true, debug: process.env.NODE_ENV === "development" }),
      optIn: () => posthog.opt_in_capturing(),
      optOut: () => posthog.opt_out_capturing(),
    };
  });
  window.addEventListener(CONSENT_EVENT, (event: Event) => {
    const detail = (event as CustomEvent<{ analytics: boolean }>).detail;
    void lifecycle.apply(detail);
  });
  const start = () => void lifecycle.apply(readConsent());
  if ("requestIdleCallback" in window) window.requestIdleCallback(start, { timeout: 4000 });
  else setTimeout(start, 2000);
}
