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
