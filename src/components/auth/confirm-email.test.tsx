// @vitest-environment node
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { afterConfirmPath, ConfirmEmail } from "./confirm-email";

const session = vi.hoisted(() => ({ current: { data: null as unknown, isPending: false } }));
const address = vi.hoisted(() => ({ query: "" }));
vi.mock("@/lib/auth-client", () => ({ authClient: { useSession: () => session.current } }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(address.query) }));

const unconfirmed = { data: { user: { email: "kb@uncoil.dev", emailVerified: false } }, isPending: false };
const goingTo = (destination: string) => `redirect_url=${encodeURIComponent(destination)}`;

beforeEach(() => {
  session.current = { data: null, isPending: false };
  address.query = "";
});

describe("the confirm screen after an email sign-up", () => {
  it("tells a new email sign-up which address to confirm, with a resend and a way to start over", () => {
    session.current = unconfirmed;
    const html = renderToStaticMarkup(<ConfirmEmail />);
    expect(html).toContain("kb@uncoil.dev");
    expect(html).toContain("Send the email again");
    expect(html).toContain("Wrong email? Start over");
    expect(html).not.toMatch(/CONVEX|Request ID/);
  });

  it("asks a signed-out visitor on the confirm screen to sign in", () => {
    expect(renderToStaticMarkup(<ConfirmEmail />)).toContain('href="/sign-in"');
  });

  it("says it can't reach Uncoil, not that the visitor is signed out, when the first session check fails", () => {
    session.current = { data: null, isPending: false, error: new TypeError("Failed to fetch") } as typeof session.current;
    const html = renderToStaticMarkup(<ConfirmEmail />);
    expect(html).toContain("We could not reach Uncoil");
    expect(html).not.toContain('href="/sign-in"');
  });

  it("sends a confirmed terminal sign-in back to its code", () => {
    const target = new URL(afterConfirmPath("/cli/login?code=BCDF-GHJK"), "https://uncoil.test");
    expect(target.pathname).toBe("/auth/callback");
    expect(target.searchParams.get("redirect_url")).toBe("/cli/login?code=BCDF-GHJK");
  });

  it("keeps the destination for someone who has to sign in first, unless it is another site", () => {
    address.query = goingTo("/pricing/checkout?plan=pro");
    expect(renderToStaticMarkup(<ConfirmEmail />)).toContain('href="/sign-in?redirect_url=%2Fpricing%2Fcheckout%3Fplan%3Dpro"');
    for (const elsewhere of ["https://evil.example", "//evil.example", "/..//evil.example"]) {
      address.query = goingTo(elsewhere);
      expect(renderToStaticMarkup(<ConfirmEmail />), elsewhere).toContain('href="/sign-in"');
    }
  });

  it("promises setup only to people who are going to setup", () => {
    session.current = unconfirmed;
    for (const [query, setup] of [["", true], [goingTo("/onboarding?intent=build"), true], [goingTo("/cli/login?code=BCDF-GHJK"), false]] as const) {
      address.query = query;
      expect(renderToStaticMarkup(<ConfirmEmail />).includes("opens setup by itself"), query).toBe(setup);
    }
  });
});
