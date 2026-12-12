import { expect, test } from "vitest";
import { addNewsletterContact } from "./newsletterList";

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
