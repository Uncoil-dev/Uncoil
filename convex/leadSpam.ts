// Flags lead form messages that look like sales spam (SEO, backlinks, outsourcing offers) so the
// inbox can put them in their own tab. Only a hint: nothing is hidden or deleted automatically.

const SPAM_WORDS = [
  "seo", "backlink", "guest post", "link building", "domain authority", "rank your", "first page of google",
  "increase traffic", "web design services", "app development services", "outsourc*", "crypto", "casino",
  "loan", "white label", "lead generation services",
];

export function looksLikeSpam(lead: { message?: string; company?: string; intent?: string; email: string }) {
  const text = `${lead.message ?? ""} ${lead.company ?? ""} ${lead.intent ?? ""}`.toLowerCase();
  let score = 0;
  // A trailing * marks a word stem ("outsourc*" matches outsource and outsourcing); others match whole words.
  for (const word of SPAM_WORDS) {
    const pattern = word.endsWith("*") ? `\\b${word.slice(0, -1)}` : `\\b${word}\\b`;
    if (new RegExp(pattern).test(text)) score += 2;
  }
  const links = (text.match(/https?:\/\/|www\./g) ?? []).length;
  if (links >= 2) score += 2;
  else if (links === 1) score += 1;
  return score >= 2;
}

// Domains reserved for tests and docs (RFC 2606/6761). No real visitor can receive mail there, so a
// lead from one is an automated check (for example the browser test against a live site) and is not emailed.
export function isReservedTestEmail(email: string) {
  const domain = email.trim().toLowerCase().split("@").pop() ?? "";
  return /(^|\.)example\.(com|net|org)$/.test(domain) || /\.(test|example|invalid|localhost)$/.test(domain);
}
