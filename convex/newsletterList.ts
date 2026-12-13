/**
 * Keeps newsletter sign-ups in a Resend contact list, so broadcasts, groups and the unsubscribe link
 * are handled there. Nothing is added unless NEWSLETTER_SEGMENT_ID names the group to put people in.
 * Resend only lets a full-access key manage contacts, so NEWSLETTER_RESEND_KEY (full access) is used when set,
 * keeping the send-only RESEND_API_KEY as narrow as it is.
 */
export type ContactResult = { ok: boolean; skipped?: boolean; status?: number };

export async function addNewsletterContact(
  email: string,
  env: Record<string, string | undefined> = process.env,
  doFetch: typeof fetch = fetch,
): Promise<ContactResult> {
  const apiKey = env.NEWSLETTER_RESEND_KEY || env.RESEND_API_KEY, segmentId = env.NEWSLETTER_SEGMENT_ID;
  if (!apiKey || !segmentId) return { ok: false, skipped: true };
  try {
    const response = await doFetch("https://api.resend.com/contacts", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ email: email.trim().toLowerCase(), unsubscribed: false, segments: [{ id: segmentId }] }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) console.error("[newsletter] contact not added, provider replied", response.status);
    return { ok: response.ok, status: response.status };
  } catch (error) {
    console.error("[newsletter] contact not added", error);
    return { ok: false };
  }
}

/**
 * Puts an address in the newsletter segment or takes it out, for the "Product updates" switch in account settings.
 * Adding tries the existing contact first and creates it when Resend does not know the address yet.
 * Removing someone who was never in the segment counts as done.
 */
export async function setNewsletterMembership(
  email: string,
  subscribed: boolean,
  env: Record<string, string | undefined> = process.env,
  doFetch: typeof fetch = fetch,
): Promise<ContactResult> {
  const apiKey = env.NEWSLETTER_RESEND_KEY || env.RESEND_API_KEY, segmentId = env.NEWSLETTER_SEGMENT_ID;
  if (!apiKey || !segmentId) return { ok: false, skipped: true };
  const address = email.trim().toLowerCase();
  const url = `https://api.resend.com/contacts/${encodeURIComponent(address)}/segments/${encodeURIComponent(segmentId)}`;
  try {
    const response = await doFetch(url, {
      method: subscribed ? "POST" : "DELETE",
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(10_000),
    });
    if (response.status === 404) return subscribed ? addNewsletterContact(address, env, doFetch) : { ok: true, status: 404 };
    if (!response.ok) console.error("[newsletter] segment change failed, provider replied", response.status);
    return { ok: response.ok, status: response.status };
  } catch (error) {
    console.error("[newsletter] segment change failed", error);
    return { ok: false };
  }
}
