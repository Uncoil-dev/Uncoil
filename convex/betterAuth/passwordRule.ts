import { APIError } from "better-auth/api";
import { isPasswordCompromised } from "better-auth/plugins";
import { MIN_PASSWORD_LENGTH } from "../../src/lib/password-rule";

/** Where someone picks a password, and the name each request gives it. Signing in is not here: an old password keeps working. */
const NEW_PASSWORD: Record<string, string> = { "/sign-up/email": "password", "/reset-password": "newPassword", "/change-password": "newPassword" };
const LOOKUP_MS = 2_000;

/**
 * Refuses a new password that is short or known from a leak. Only the first five characters of its SHA-1 hash leave
 * our server. When the list does not answer in time the password is accepted, so an outage there never stops a sign-up.
 */
export async function checkNewPassword(path: string, body: unknown) {
  const password = (body as Record<string, unknown> | undefined)?.[NEW_PASSWORD[path] ?? ""];
  if (typeof password !== "string") return;
  if (password.length < MIN_PASSWORD_LENGTH) throw refused(`Use at least ${MIN_PASSWORD_LENGTH} characters for your password.`);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_done, fail) => { timer = setTimeout(() => fail(new Error("no answer in time")), LOOKUP_MS); });
  const leaked = await Promise.race([isPasswordCompromised(password), late]).catch((error: Error) => {
    console.warn("Leaked password check skipped:", error.message);
    return false;
  });
  clearTimeout(timer);
  if (leaked) throw refused("This password is on a public list of leaked passwords, so it is easy to guess. Pick another one.");
}

const refused = (message: string) => new APIError("BAD_REQUEST", { message, code: "PASSWORD_REFUSED" });
