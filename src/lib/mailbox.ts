/** Mail providers where "name+tag" lands in the inbox of "name". */
const PLUS_TAG_DOMAINS = new Set([
  "gmail.com", "outlook.com", "hotmail.com", "live.com", "yahoo.com", "icloud.com", "me.com", "mac.com",
  "protonmail.com", "proton.me", "fastmail.com", "zoho.com",
]);

/**
 * One spelling for every way to write the address of one inbox: Gmail ignores dots, and several providers ignore a
 * "+tag". Use it to compare addresses. Never show it or send mail to it: people see the address the way they typed it.
 *
 * Accounts made before `user.mailbox` existed have this spelling stored as their email, so the rules must stay the same.
 */
export function mailboxOf(email: string): string {
  const address = email.trim().toLowerCase();
  const at = address.lastIndexOf("@");
  if (at === -1) return address;
  let name = address.slice(0, at);
  let domain = address.slice(at + 1);
  if (domain === "googlemail.com") domain = "gmail.com";
  if (PLUS_TAG_DOMAINS.has(domain)) name = name.split("+")[0];
  if (domain === "gmail.com") name = name.replaceAll(".", "");
  return `${name}@${domain}`;
}

/** Whether two addresses reach the same inbox. */
export const sameMailbox = (a: string, b: string) => mailboxOf(a) === mailboxOf(b);
