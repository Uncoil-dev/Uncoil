"use client";

import { usePathname } from "next/navigation";
import Script from "next/script";
import { useEffect, useLayoutEffect } from "react";
import { analyticsScope } from "@/lib/analytics-scope";
import { CONSENT_EVENT, type ConsentEvent } from "@/lib/consent";
import { applyAnalyticsConsent, googleConsentBootstrap } from "@/lib/google-consent";
import { leaveLooserTagManager, scheduleTagManager } from "@/lib/tag-manager";

const containerId = process.env.NEXT_PUBLIC_GOOGLE_TAG_MANAGER_ID || "GTM-ML988J2S";

// Runs before the browser paints the new page, and stays quiet on the server.
const useBrowserLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/**
 * Loads the Uncoil GTM container. GA4 is configured inside GTM so the site
 * has one analytics delivery path and cannot double-count page views.
 * Consent mode defaults are set before the container, so Google tags store
 * nothing until the visitor accepts in the consent banner.
 * The page decides how much of the container may run (see analytics-scope).
 * The container itself loads once the browser is idle so it never competes
 * with first render and input handling.
 */
export function GoogleTagManager() {
  const scope = analyticsScope(usePathname() ?? "/dashboard");

  useBrowserLayoutEffect(() => leaveLooserTagManager(window, scope), [scope]);
  // The consent script below is a child, so its effect runs before this one and the defaults are always set first.
  useEffect(() => scheduleTagManager(window, containerId, scope), [scope]);

  useEffect(() => {
    const onConsent = (event: Event) => {
      applyAnalyticsConsent(window as Parameters<typeof applyAnalyticsConsent>[0], (event as ConsentEvent).detail);
    };
    window.addEventListener(CONSENT_EVENT, onConsent);
    return () => window.removeEventListener(CONSENT_EVENT, onConsent);
  }, []);

  return (
    <Script id="uncoil-google-consent" strategy="afterInteractive">
      {googleConsentBootstrap()}
    </Script>
  );
}
