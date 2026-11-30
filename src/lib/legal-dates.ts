/** ISO dates the legal pages were last updated; the page header and the sitemap both read these. */
export const LEGAL_UPDATED = {
  "/privacy": "2026-05-16",
  "/terms": "2026-05-16",
  "/cookie-policy": "2026-05-16",
} as const;

export type LegalPath = keyof typeof LEGAL_UPDATED;

/** Formats an ISO date as "16 May 2026" for display. */
export function formatLegalDate(iso: string): string {
  return new Date(`${iso}T00:00:00.000Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}
