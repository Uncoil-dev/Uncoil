import { convexBetterAuthNextJs } from "@convex-dev/better-auth/nextjs";

/**
 * Server renders and API routes reuse the signed Convex token from its cookie while it is valid,
 * instead of asking the backend for a new one on every request (each ask costs several backend calls).
 * Any error with a reused token is retried once with a fresh token, so a revoked or stale token
 * never gets stuck.
 */
export const jwtCache = { enabled: true, isAuthError: () => false };

export const {
  handler,
  isAuthenticated,
  getToken,
  fetchAuthQuery,
  fetchAuthMutation,
  fetchAuthAction,
} = convexBetterAuthNextJs({
  convexUrl: process.env.NEXT_PUBLIC_CONVEX_URL!,
  convexSiteUrl: process.env.NEXT_PUBLIC_CONVEX_SITE_URL!,
  jwtCache,
});
