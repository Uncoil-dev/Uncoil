import type { BetterAuthPlugin } from "better-auth";
import { createAuthEndpoint, getSessionFromCtx } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import type { GenericCtx } from "@convex-dev/better-auth/utils";
import { internal } from "../_generated/api";
import type { DataModel } from "../_generated/dataModel";
import { SAML_BROWSER_COOKIE, SAML_LINK_COOKIE, hashLoginCode } from "../../src/lib/login-code-hash";

/**
 * Last step of company sign-in (SAML). The web server checks the identity provider's signed answer and stores a
 * one-time code; this endpoint uses the code up, opens a normal session in the right workspace and sends the person on.
 */
export const samlFinish = (convexCtx: GenericCtx<DataModel>) => ({
  id: "uncoil-saml-finish",
  endpoints: {
    samlFinish: createAuthEndpoint("/saml/finish", {
      method: "GET",
    }, async (ctx) => {
      const fail = (reason: string) => { throw ctx.redirect(`/sign-in?sso=${reason}`); };
      const code = typeof ctx.query?.code === "string" ? ctx.query.code : "";
      if (code.length < 20 || code.length > 200 || !("runMutation" in convexCtx)) return fail("expired");
      const current = await getSessionFromCtx(ctx).catch(() => null);
      // Set by the start step when a signed-in person pressed "Link company sign-in" in this browser.
      const linkToken = ctx.getCookie(SAML_LINK_COOKIE);
      if (linkToken) ctx.setCookie(SAML_LINK_COOKIE, "", { path: "/api/auth/saml", maxAge: 0 });
      const browser = ctx.getCookie(SAML_BROWSER_COOKIE);
      if (browser) ctx.setCookie(SAML_BROWSER_COOKIE, "", { path: "/api/auth/saml", maxAge: 0 });
      const result = await convexCtx.runMutation(internal.samlSso.completeLogin, {
        codeHash: await hashLoginCode(code),
        browserHash: browser ? await hashLoginCode(browser) : undefined,
        sessionUserId: current?.user.id,
        linkTokenHash: linkToken ? await hashLoginCode(linkToken) : undefined,
      });
      if ("error" in result) return fail(result.error);
      const user = await ctx.context.internalAdapter.findUserById(result.userId);
      if (!user) return fail("expired");
      const session = await ctx.context.internalAdapter.createSession(user.id, false, { activeOrganizationId: result.organizationId });
      await setSessionCookie(ctx, { session, user });
      throw ctx.redirect("/dashboard");
    }),
  },
}) satisfies BetterAuthPlugin;
