// @vitest-environment node
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { DEVICE_LOGIN_TTL_MS } from "../../../convex/deviceLogins";
import AuthErrorPage from "@/app/(frontend)/auth/error/page";
import { TERMINAL_SAFETY } from "./cli-login-confirm";
import { signedInDestination } from "./better-auth-form";
import { CHECK_EMAIL_PATH, checkEmailPath } from "./confirm-email";

const session = vi.hoisted(() => ({ current: { data: null as unknown, isPending: false } }));
vi.mock("@/lib/auth-client", () => ({ authClient: { useSession: () => session.current } }));

describe("small auth pages in the shared frame", () => {
  it("gives the sign-in error page one heading above a single way back to sign in", () => {
    const html = renderToStaticMarkup(<AuthErrorPage />);
    expect(html.match(/<h1[\s>]/g)).toHaveLength(1);
    expect(html.match(/href="\/sign-in"/g)).toHaveLength(1);
    expect(html.indexOf("<h1")).toBeLessThan(html.indexOf('href="/sign-in"'));
    expect(html).toContain("No account changes were made");
  });

  it("states the same code lifetime on the terminal page as the device login uses", () => {
    const minutes = DEVICE_LOGIN_TTL_MS / 60_000;
    expect(TERMINAL_SAFETY.map((row) => row.text).join(" ")).toContain(`after ${minutes} minutes`);
  });

  it("keeps an unconfirmed sign-up on the check-email page, while sign-in still goes into the app", () => {
    const onHold = new URL(signedInDestination({ emailVerified: false }, "/pricing/checkout?plan=pro&interval=annual", "sign-up"), "https://uncoil.test");
    expect(onHold.pathname).toBe(CHECK_EMAIL_PATH);
    expect(onHold.searchParams.get("redirect_url")).toBe("/pricing/checkout?plan=pro&interval=annual");
    expect(signedInDestination({ emailVerified: true }, "/onboarding", "sign-up")).toBe("/onboarding");
    expect(signedInDestination({ emailVerified: false }, "/dashboard", "sign-in")).toBe("/dashboard");
  });

  it("keeps a picked paid plan in the check-email address, and adds nothing else to it", () => {
    const picked = "/pricing/checkout?plan=pro&interval=annual";
    expect(new URL(checkEmailPath(picked), "https://uncoil.dev").searchParams.get("redirect_url")).toBe(picked);
    expect(checkEmailPath("/onboarding")).toBe(CHECK_EMAIL_PATH);
  });
});
