import type { BetterAuthOptions } from "better-auth";

type BotCheck = { apiUrl: string; apiKey: string };
type Handler = (request: Request) => Promise<Response>;

const PAYMENT_REQUIRED = 402;

/** The bot check refuses for good reasons too, and its error does not say which, so the service is asked once more. */
async function allowanceUsedUp({ apiUrl, apiKey }: BotCheck) {
  try {
    const response = await fetch(`${apiUrl}/api/v1/security/check`, {
      method: "POST",
      headers: { "x-api-key": apiKey, "content-type": "application/json" },
      body: JSON.stringify({ visitorId: null, requestId: null, ip: null, path: "/sign-up/email", config: {} }),
      signal: AbortSignal.timeout(3_000),
    });
    return response.status === PAYMENT_REQUIRED;
  } catch {
    return false;
  }
}

/**
 * The same options for a second try without Better Auth's bot check. The first try got past Cloudflare's check and the
 * limit per address before it was refused. They are left out here because a Cloudflare token works once.
 */
export function withoutBotCheck(options: BetterAuthOptions): BetterAuthOptions {
  return { ...options, rateLimit: { enabled: false }, plugins: options.plugins?.filter(({ id }) => id !== "sentinel" && id !== "captcha") };
}

/**
 * Better Auth's bot check has a monthly allowance. Its plugin lets people through when the service is down or too busy,
 * but turns a "payment required" answer into "Access denied." for every sign-up and sign-in. Those requests get a second
 * try without it. Any other refusal stands.
 */
export async function openWhenAllowanceIsUsedUp(request: Request, options: BetterAuthOptions, first: Handler, second: () => Handler): Promise<Response> {
  const again = request.method === "GET" ? null : request.clone();
  const response = await first(request);
  if (!again || response.status !== 403) return response;
  const body = (await response.clone().json().catch(() => null)) as { code?: string } | null;
  const botCheck = options.plugins?.find(({ id }) => id === "sentinel")?.options as BotCheck | undefined;
  if (body?.code !== "SECURITY_CHECK_REJECTED" || !botCheck || !(await allowanceUsedUp(botCheck))) return response;
  console.error("[auth] the bot check's monthly allowance is used up, trying the request without it");
  return second()(again);
}
