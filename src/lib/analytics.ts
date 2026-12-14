import posthog from "posthog-js";
import { readConsent } from "./consent";

/**
 * Funnel steps that Google Analytics should count as key events. Tag Manager
 * forwards these dataLayer events to GA4 under the same names.
 */
const TAG_MANAGER_EVENTS = new Set(["sign_up", "project_created", "first_trace_received"]);

export function captureAnalytics(event: string, properties?: Record<string, unknown>): void {
  if (typeof window === "undefined" || !readConsent().analytics) return;
  posthog.capture(event, properties);
  if (TAG_MANAGER_EVENTS.has(event)) {
    const layer = ((window as unknown as { dataLayer?: unknown[] }).dataLayer ??= []);
    layer.push({ event, ...properties });
  }
}
