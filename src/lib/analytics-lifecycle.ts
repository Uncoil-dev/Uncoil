import type { ConsentState } from "./consent";

export function createAnalyticsLifecycle(operations: { initialize: () => void; optIn: () => void; optOut: () => void }) {
  let initialized = false;
  return { apply(consent: Pick<ConsentState, "analytics">) { if (consent.analytics) { if (!initialized) { operations.initialize(); initialized = true; } operations.optIn(); } else if (initialized) operations.optOut(); } };
}

type AnalyticsOperations = Parameters<typeof createAnalyticsLifecycle>[0];

// Defers loading the analytics library until consent is first granted. Consent
// changes made while the library is loading are applied once it is ready.
export function createLazyAnalyticsLifecycle(load: () => Promise<AnalyticsOperations>) {
  let lifecycle: Promise<ReturnType<typeof createAnalyticsLifecycle>> | null = null;
  let latest = false;
  return {
    apply(consent: Pick<ConsentState, "analytics">): Promise<void> {
      latest = consent.analytics;
      if (!lifecycle) {
        if (!latest) return Promise.resolve();
        lifecycle = load().then(createAnalyticsLifecycle);
      }
      return lifecycle.then((ready) => ready.apply({ analytics: latest }));
    },
  };
}
