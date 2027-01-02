import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

// External services and framework pieces only: Convex, the auth client, the Next.js router and image.
const authState = vi.hoisted(() => ({ signedIn: true, loading: false }));
vi.mock("convex/react", () => ({
  useMutation: () => vi.fn(),
  useConvexAuth: () => ({ isAuthenticated: !authState.loading, isLoading: authState.loading }),
}));
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("@/components/dashboard/domain-join", () => ({ DomainJoinOffer: () => null }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@/lib/auth-client", () => ({
  authClient: { useSession: () => ({ data: authState.signedIn && !authState.loading ? { user: { email: "a@example.com", name: "A" } } : null, isPending: authState.loading }) },
}));

const { ProjectStep } = await import("./project-step");
const { queuedSubmitAction, resendConfirmation, verificationSentMessage } = await import("./project-step-queue");

describe("ProjectStep", () => {
  it("starts with a project name so the first step is one click", () => {
    const html = renderToStaticMarkup(createElement(ProjectStep));
    expect(html).toMatch(/<input[^>]*id="project-name"[^>]*value="my-first-agent"/);
    const submit = html.match(/<button[^>]*type="submit"[^>]*>/)?.[0] ?? "";
    expect(submit).toContain('type="submit"');
    expect(submit).not.toMatch(/\sdisabled(=|\s|>)/);
  });

  it("shows the form at once while sign-in still loads", () => {
    authState.loading = true;
    try {
      const html = renderToStaticMarkup(createElement(ProjectStep));
      expect(html).toContain('id="project-name"');
      expect(html).not.toMatch(/<button[^>]*type="submit"[^>]*\sdisabled=/);
    } finally {
      authState.loading = false;
    }
  });

  it("keeps the optional goal question folded away and offers no name chips, so the page asks for one thing", () => {
    const html = renderToStaticMarkup(createElement(ProjectStep));
    expect(html).toMatch(/<details(?![^>]*\sopen)[^>]*>[\s\S]*id="project-goal"/);
    expect(html).not.toContain("Name ideas");
  });

  it("holds a submit made while the workspace loads and runs it once ready", () => {
    expect(queuedSubmitAction(false, "loading")).toBe("none");
    expect(queuedSubmitAction(true, "loading")).toBe("wait");
    expect(queuedSubmitAction(true, "authenticated")).toBe("run");
    expect(queuedSubmitAction(true, "unauthenticated")).toBe("fail");
    expect(queuedSubmitAction(true, "error")).toBe("fail");
  });

  it("names the address the confirmation email went to", () => {
    expect(verificationSentMessage("a@example.com")).toContain("a@example.com");
  });

  it("does not say the confirmation email was sent when the send was refused or never left", async () => {
    expect(await resendConfirmation(async () => ({ error: { status: 429 } }), "a@example.com")).toEqual({ sent: false, note: "Too many tries. Wait a minute, then try again." });
    expect((await resendConfirmation(async () => { throw new TypeError("Failed to fetch"); }, "a@example.com")).sent).toBe(false);
    expect((await resendConfirmation(async () => ({ error: { code: "EMAIL_ALREADY_VERIFIED" } }), "a@example.com")).note).toContain("already confirmed");
    expect(await resendConfirmation(async () => ({}), "a@example.com")).toEqual({ sent: true, note: verificationSentMessage("a@example.com") });
  });

  it("has an alert region on the page, so a failed create is read out", () => {
    expect(renderToStaticMarkup(createElement(ProjectStep))).toMatch(/role="alert"/);
  });

  it("gives a signed-out visitor a sign-in link that returns to this page, and a way to sign up", () => {
    authState.signedIn = false;
    try {
      const html = renderToStaticMarkup(createElement(ProjectStep));
      expect(html).toContain('href="/sign-in?redirect_url=%2Fonboarding%2Fproject"');
      expect(html).toContain("Create a free account");
      expect(html).not.toContain('id="project-name"');
    } finally {
      authState.signedIn = true;
    }
  });
});
