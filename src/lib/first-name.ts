/** The first name to greet someone with, or nothing when the account only has an email address as its name. */
export function firstName(name: string | null | undefined) {
  const first = name?.trim().split(/\s+/)[0] ?? "";
  return first.includes("@") ? "" : first.slice(0, 24);
}
