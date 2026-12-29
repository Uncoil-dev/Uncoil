// @vitest-environment node
import { createAuthClient } from "better-auth/client";
import { describe, expect, it } from "vitest";
import { readEmailConfirmation } from "./email-confirmation";

/** Asks through the real sign-in client, with only the network answer made up. */
function ask(answer: () => Promise<Response>) {
  const client = createAuthClient({ baseURL: "https://uncoil.test", fetchOptions: { customFetchImpl: answer } });
  return readEmailConfirmation(() => client.getSession());
}
const json = (body: unknown, status = 200) => async () => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const signedIn = (emailVerified: boolean) => json({ session: { id: "s1" }, user: { id: "u1", email: "new@example.com", emailVerified } });

describe("checking whether the email is confirmed", () => {
  it("tells confirmed from still waiting", async () => {
    expect(await ask(signedIn(true))).toEqual({ state: "confirmed" });
    expect(await ask(signedIn(false))).toEqual({ state: "waiting" });
  });

  it("says the connection is the problem when the browser is offline", async () => {
    for (const words of ["Failed to fetch", "NetworkError when attempting to fetch resource.", "Load failed"]) {
      const answer = await ask(() => Promise.reject(new TypeError(words)));
      expect(answer, words).toEqual({ state: "unreachable", message: "We could not reach Uncoil. Check your connection and try again." });
    }
  });

  it("does not call a server error or a rate limit unconfirmed", async () => {
    expect(await ask(json({ message: "[CONVEX H(1)] Server Error" }, 500))).toEqual({ state: "unreachable", message: "Something went wrong on our side. Try again in a minute." });
    expect(await ask(json({}, 429))).toEqual({ state: "unreachable", message: "Too many tries. Wait a minute, then try again." });
  });

  it("notices a sign-in that has ended", async () => {
    expect(await ask(json(null))).toEqual({ state: "signed-out" });
  });
});
