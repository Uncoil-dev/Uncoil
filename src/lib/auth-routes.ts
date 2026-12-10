// Routes that draw their own full-screen layout, so the marketing navbar and footer stay hidden.
const AUTH_ROUTES = [
  "/sign-in",
  "/sign-up",
  "/sign-out",
  "/forgot-password",
  "/reset-password",
  "/accept-invitation",
  "/auth/error",
  "/auth/callback",
  "/cli/login",
  "/share",
];

export function isAuthRoute(pathname: string) {
  return AUTH_ROUTES.some((route) => pathname.startsWith(route));
}
