import { expect, test } from "vitest";
import { addNewsletterContact, setNewsletterMembership } from "./newsletterList";

test("does nothing until a group is configured, then adds the lowercased address to it", async () => {
  const calls: { url: string; body: unknown }[] = [];
  const fake = (async (url: string, init: RequestInit) => {
    calls.push({ url, body: JSON.parse(String(init.body)) });
    return new Response("{}", { status: 200 });
  }) as unknown as typeof fetch;

  expect(await addNewsletterContact("A@B.io", { RESEND_API_KEY: "k" }, fake)).toEqual({ ok: false, skipped: true });
  expect(calls).toHaveLength(0);

  expect(await addNewsletterContact(" A@B.io ", { RESEND_API_KEY: "k", NEWSLETTER_SEGMENT_ID: "seg1" }, fake)).toEqual({ ok: true, status: 200 });
  expect(calls).toEqual([{ url: "https://api.resend.com/contacts", body: { email: "a@b.io", unsubscribed: false, segments: [{ id: "seg1" }] } }]);

  const auth: string[] = [];
  const spy = (async (_u: string, init: RequestInit) => { auth.push(String((init.headers as Record<string, string>).Authorization)); return new Response("{}", { status: 200 }); }) as unknown as typeof fetch;
  await addNewsletterContact("a@b.io", { RESEND_API_KEY: "send", NEWSLETTER_RESEND_KEY: "full", NEWSLETTER_SEGMENT_ID: "s" }, spy);
  expect(auth).toEqual(["Bearer full"]);
});

test("the Product updates switch adds an unknown address as a new contact and removes it from the segment again", async () => {
  const calls: { method: string; url: string }[] = [];
  const known = new Set<string>();
  const fake = (async (url: string, init: RequestInit) => {
    calls.push({ method: String(init.method), url });
    if (url === "https://api.resend.com/contacts") { known.add("a@b.io"); return new Response("{}", { status: 200 }); }
    return new Response("{}", { status: known.has("a@b.io") ? 200 : 404 });
  }) as unknown as typeof fetch;
  const env = { RESEND_API_KEY: "k", NEWSLETTER_SEGMENT_ID: "seg1" };

  expect(await setNewsletterMembership("A@B.io", true, env, fake)).toEqual({ ok: true, status: 200 });
  expect(await setNewsletterMembership("a@b.io", false, env, fake)).toEqual({ ok: true, status: 200 });
  expect(calls).toEqual([
    { method: "POST", url: "https://api.resend.com/contacts/a%40b.io/segments/seg1" },
    { method: "POST", url: "https://api.resend.com/contacts" },
    { method: "DELETE", url: "https://api.resend.com/contacts/a%40b.io/segments/seg1" },
  ]);
  // Turning it off for an address Resend never saw is already done.
  known.clear();
  expect((await setNewsletterMembership("new@b.io", false, env, fake)).ok).toBe(true);
});
