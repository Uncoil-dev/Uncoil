/** SHA-256 of a one-time sign-in code, hex. Only the hash is stored; the code itself travels once, in the browser's redirect. */
export async function hashLoginCode(code: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(code));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** httpOnly cookie that carries a "link my account" token from the start of company sign-in to its last step. */
export const SAML_LINK_COOKIE = "uncoil_saml_link";

/** httpOnly cookie, set where the identity provider's answer is checked, that ties a one-time code to that browser. */
export const SAML_BROWSER_COOKIE = "uncoil_saml_browser";
