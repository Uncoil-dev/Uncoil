import assert from "node:assert/strict";
import test from "node:test";
import { CONSENT_KEY, CONSENT_VERSION, defaultConsent, hasCurrentConsent, readConsent } from "./consent.ts";
import { applyAnalyticsConsent, googleConsentBootstrap } from "./google-consent.ts";

function installStorage(value: string | null, throwing = false) {
  const store = new Map<string, string>();
  if (value !== null) store.set(CONSENT_KEY, value);
  Object.defineProperty(globalThis, "window", { configurable: true, value: {
    localStorage: { getItem: () => { if (throwing) throw new Error("blocked"); return store.get(CONSENT_KEY) ?? null; } },
  } });
}

test("analytics and marketing are both opt-in", () => { delete (globalThis as { window?: unknown }).window; assert.deepEqual(defaultConsent, { version: CONSENT_VERSION, analytics: false, marketing: false }); assert.deepEqual(readConsent(), defaultConsent); });
test("malformed and old storage fall back safely", () => { installStorage("not-json"); assert.equal(hasCurrentConsent(), false); assert.deepEqual(readConsent(), defaultConsent); installStorage(JSON.stringify({ version: "old", analytics: false, marketing: false })); assert.equal(hasCurrentConsent(), false); assert.equal(readConsent().analytics, false); });
test("unavailable storage never crashes", () => { installStorage(null, true); assert.equal(hasCurrentConsent(), false); assert.deepEqual(readConsent(), defaultConsent); });

function runBootstrap(stored: string | null) {
  const dataLayer: unknown[][] = [];
  const store = new Map<string, string>();
  if (stored !== null) store.set(CONSENT_KEY, stored);
  const win: Record<string, unknown> = { dataLayer };
  const localStorage = { getItem: (k: string) => store.get(k) ?? null };
  new Function("window", "localStorage", "dataLayer", googleConsentBootstrap())(win, localStorage, dataLayer);
  return dataLayer.map((args) => Array.from(args as ArrayLike<unknown>));
}

test("Google consent defaults to denied when the visitor has not chosen", () => {
  const calls = runBootstrap(null);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].slice(0, 2), ["consent", "default"]);
  assert.equal((calls[0][2] as Record<string, string>).analytics_storage, "denied");
  assert.equal((calls[0][2] as Record<string, string>).ad_storage, "denied");
});
test("Google consent grants analytics only after a saved accept", () => {
  const accepted = runBootstrap(JSON.stringify({ version: CONSENT_VERSION, analytics: true, marketing: false }));
  assert.deepEqual(accepted[1], ["consent", "update", { analytics_storage: "granted" }]);
  assert.equal(runBootstrap(JSON.stringify({ version: CONSENT_VERSION, analytics: false, marketing: false })).length, 1);
  assert.equal(runBootstrap(JSON.stringify({ version: "old", analytics: true, marketing: false })).length, 1);
  assert.equal(runBootstrap("not-json").length, 1);
});
test("Google ad signals are granted only after a saved marketing accept", () => {
  const all = runBootstrap(JSON.stringify({ version: CONSENT_VERSION, analytics: true, marketing: true }));
  assert.deepEqual(all[2], ["consent", "update", { ad_storage: "granted", ad_user_data: "granted", ad_personalization: "granted" }]);
  assert.equal(runBootstrap(JSON.stringify({ version: "old", analytics: true, marketing: true })).length, 1);
});

test("accepting all grants Google storage and ad signals and tells GTM so Clarity can start", () => {
  const dataLayer: unknown[] = [];
  const gtagCalls: unknown[][] = [];
  const win = { dataLayer, gtag: (...args: unknown[]) => { gtagCalls.push(args); } };
  applyAnalyticsConsent(win, { analytics: true, marketing: true });
  assert.deepEqual(gtagCalls, [["consent", "update", { analytics_storage: "granted", ad_storage: "granted", ad_user_data: "granted", ad_personalization: "granted" }]]);
  assert.deepEqual(dataLayer, [{ event: "analytics_consent_granted" }]);
});
test("withdrawing analytics denies Google storage and stops Clarity cookies", () => {
  const dataLayer: unknown[] = [];
  const gtagCalls: unknown[][] = [];
  const clarityCalls: unknown[][] = [];
  const win = { dataLayer, gtag: (...args: unknown[]) => { gtagCalls.push(args); }, clarity: (...args: unknown[]) => { clarityCalls.push(args); } };
  applyAnalyticsConsent(win, { analytics: false, marketing: false });
  assert.deepEqual(gtagCalls, [["consent", "update", { analytics_storage: "denied", ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied" }]]);
  assert.deepEqual(dataLayer, []);
  assert.deepEqual(clarityCalls, [["consent", false]]);
  applyAnalyticsConsent({}, { analytics: false, marketing: false });
});
