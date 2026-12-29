import { captcha } from "better-auth/plugins";

type BotCheck = ReturnType<typeof captcha>;

/**
 * Cloudflare Turnstile on email sign-up, so a script cannot create accounts and send confirmation
 * emails to made-up addresses. On only when the deployment has a secret: a self-hosted copy works
 * without one. Sign-in, GitHub and Google are left alone.
 */
export function signUpBotCheck(): BotCheck[] {
  const secretKey = process.env.TURNSTILE_SECRET_KEY;
  if (!secretKey) return [];
  const plugin = captcha({ provider: "cloudflare-turnstile", secretKey, endpoints: ["/sign-up/email"], expectedAction: "sign-up" });
  return [{
    ...plugin,
    // The address on a request can be our own web server's, so Cloudflare is not sent one to compare.
    onRequest: (request, ctx) =>
      plugin.onRequest(request, { ...ctx, options: { ...ctx.options, advanced: { ...ctx.options.advanced, ipAddress: { disableIpTracking: true } } } }),
  }];
}
