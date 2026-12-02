import { CONSENT_KEY, CONSENT_VERSION } from "./consent.ts";

/**
 * Inline script that must run before the GTM container loads. It sets Google
 * consent mode defaults to denied, then grants analytics storage only when the
 * visitor has already accepted analytics in the consent banner. Ad storage stays
 * denied because Uncoil runs no advertising tags.
 */
export function googleConsentBootstrap(key = CONSENT_KEY, version = CONSENT_VERSION): string {
  return `window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}window.gtag=window.gtag||gtag;
gtag('consent','default',{analytics_storage:'denied',ad_storage:'denied',ad_user_data:'denied',ad_personalization:'denied',functionality_storage:'granted',security_storage:'granted'});
try{var c=JSON.parse(localStorage.getItem(${JSON.stringify(key)})||'null');if(c&&c.version===${JSON.stringify(version)}&&c.analytics===true){gtag('consent','update',{analytics_storage:'granted'});}}catch(e){}`;
}
