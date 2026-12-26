import { CONSENT_COOKIE, CONSENT_KEY, CONSENT_VERSION, consentCookieDomain } from "./consent.ts";

/**
 * Inline script that must run before the GTM container loads. It sets Google
 * consent mode defaults to denied, then restores what the visitor already chose
 * in the consent banner (shared cookie first, then local storage): analytics
 * grants analytics storage, marketing grants
 * the three Google ad signals.
 */
export function googleConsentBootstrap(key = CONSENT_KEY, version = CONSENT_VERSION, cookie = CONSENT_COOKIE): string {
  return `window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}window.gtag=window.gtag||gtag;
gtag('consent','default',{analytics_storage:'denied',ad_storage:'denied',ad_user_data:'denied',ad_personalization:'denied',functionality_storage:'granted',security_storage:'granted'});
try{var m=(typeof document!=='undefined'?document.cookie:'').match(new RegExp('(?:^|; )'+${JSON.stringify(cookie)}+'=([^;]*)'));var c=JSON.parse((m&&decodeURIComponent(m[1]))||localStorage.getItem(${JSON.stringify(key)})||'null');if(c&&c.version===${JSON.stringify(version)}){if(c.analytics===true){gtag('consent','update',{analytics_storage:'granted'});}if(c.marketing===true){gtag('consent','update',{ad_storage:'granted',ad_user_data:'granted',ad_personalization:'granted'});}}}catch(e){}`;
}

type ConsentWindow = {
  dataLayer?: unknown[];
  gtag?: (...args: unknown[]) => void;
  clarity?: (...args: unknown[]) => void;
  document?: { cookie: string };
  location?: { hostname: string };
};

/** Clarity only runs on public pages, so pages without it remove its cookies themselves. */
function clearClarityCookies({ document, location }: ConsentWindow) {
  if (!document || !location) return;
  const domain = consentCookieDomain(location.hostname);
  for (const name of ["_clck", "_clsk"]) {
    document.cookie = `${name}=; Max-Age=0; Path=/`;
    if (domain) document.cookie = `${name}=; Max-Age=0; Path=/; Domain=${domain}`;
  }
}

/**
 * Applies a consent banner choice. Google tags get a consent mode update:
 * analytics storage follows the analytics choice and the Google ad signals
 * follow the marketing choice. On accept, a dataLayer event lets GTM start
 * Microsoft Clarity right away instead of on the next page load. On
 * withdrawal, Clarity is told to stop and its cookies are removed.
 */
export function applyAnalyticsConsent(win: ConsentWindow, { analytics, marketing }: { analytics: boolean; marketing: boolean }) {
  const ads = marketing ? "granted" : "denied";
  win.gtag?.("consent", "update", { analytics_storage: analytics ? "granted" : "denied", ad_storage: ads, ad_user_data: ads, ad_personalization: ads });
  if (analytics) (win.dataLayer ??= []).push({ event: "analytics_consent_granted" });
  else {
    win.clarity?.("consent", false);
    clearClarityCookies(win);
  }
}
