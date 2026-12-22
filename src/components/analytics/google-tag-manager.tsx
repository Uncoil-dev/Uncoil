"use client";

import Script from "next/script";
import { useEffect } from "react";
import { CONSENT_EVENT, type ConsentEvent } from "@/lib/consent";
import { uncoilOnly } from "@/lib/self-hosted";
import { applyAnalyticsConsent, googleConsentBootstrap } from "@/lib/google-consent";

const containerId = process.env.NEXT_PUBLIC_GOOGLE_TAG_MANAGER_ID || uncoilOnly("GTM-ML988J2S");

/**
 * Loads the Uncoil GTM container, or nothing on a copy with its own address and no container of its own. GA4 is configured inside GTM so the site
 * has one analytics delivery path and cannot double-count page views.
 * Consent mode defaults are set before the container, so Google tags store
 * nothing until the visitor accepts in the consent banner.
 * The container itself loads once the browser is idle so it never competes
 * with first render and input handling.
 */
export function GoogleTagManager() {
  useEffect(() => {
    const onConsent = (event: Event) => {
      applyAnalyticsConsent(window as Parameters<typeof applyAnalyticsConsent>[0], (event as ConsentEvent).detail);
    };
    window.addEventListener(CONSENT_EVENT, onConsent);
    return () => window.removeEventListener(CONSENT_EVENT, onConsent);
  }, []);

  if (!containerId) return null;
  return (
    <>
      <Script id="uncoil-google-consent" strategy="afterInteractive">
        {googleConsentBootstrap()}
      </Script>
      <Script id="uncoil-google-tag-manager" strategy="lazyOnload">
        {`(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src='https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);})(window,document,'script','dataLayer','${containerId}');`}
      </Script>
    </>
  );
}
