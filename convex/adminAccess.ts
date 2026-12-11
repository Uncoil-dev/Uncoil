// One shared rule for "who counts as an Uncoil admin". Pure on purpose, so a test can prove it.
// Anyone not matched here never reaches the admin data. The backend also requires a verified email.
// An exact list, never a whole domain: one leaked company mailbox must not open the admin.
// Gmail ignores dots, so both spellings are the same owner mailbox.
export const BUILT_IN_ADMIN_EMAILS = ["admin@uncoil.dev", "kristoffer.bon@gmail.com", "kristofferbon@gmail.com"];

export function isAllowedAdminEmail(email: string | null | undefined, extraEmails: string[] = []): boolean {
  if (typeof email !== "string") return false;
  const value = email.trim().toLowerCase();
  const parts = value.split("@");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return false;
  const allowed = [...BUILT_IN_ADMIN_EMAILS, ...extraEmails.map((x) => x.trim().toLowerCase())];
  return allowed.includes(value);
}
