import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

// External services and framework pieces only: Convex, the auth client, the Next.js router and image.
const authState = vi.hoisted(() => ({ signedIn: true }));
vi.mock("convex/react", () => ({
  useMutation: () => vi.fn(),
  useConvexAuth: () => ({ isAuthenticated: true, isLoading: false }),
}));
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("@/components/dashboard/domain-join", () => ({ DomainJoinOffer: () => null }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/auth-client", () => ({
  authClient: { useSession: () => ({ data: authState.signedIn ? { user: { email: "a@example.com", name: "A" } } : null, isPending: false }) },
}));

const { ProjectStep } = await import("./project-step");
const { queuedSubmitAction, verificationSentMessage } = await import("./project-step-queue");
const { KeyGonePanel } = await import("./api-key-step");

describe("ProjectStep", () => {
  it("starts with a project name so the first step is one click", () => {
    const html = renderToStaticMarkup(createElement(ProjectStep));
    expect(html).toMatch(/<input[^>]*id="project-name"[^>]*value="my-first-agent"/);
    const submit = html.match(/<button[^>]*type="submit"[^>]*>/)?.[0] ?? "";
    expect(submit).toContain('type="submit"');
    expect(submit).not.toMatch(/\sdisabled(=|\s|>)/);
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

  it("has an alert region on the page, so a failed create is read out", () => {
    expect(renderToStaticMarkup(createElement(ProjectStep))).toMatch(/role="alert"/);
  });

  it("gives a signed-out visitor a sign-in link that returns to this page, and a way to sign up", () => {
    authState.signedIn = false;
    try {
      const html = renderToStaticMarkup(createElement(ProjectStep));
      expect(html).toContain('href="/sign-in?redirect_url=%2Fonboarding%2Fproject"');
      expect(html).toContain("Create a free account");
    } finally {
      authState.signedIn = true;
    }
  });
});

describe("key page after the one-time key is gone", () => {
  it("lets a person whose project exists carry on to step 3 instead of only starting over", () => {
    const html = renderToStaticMarkup(createElement(KeyGonePanel, { projectId: "proj_1" }));
    expect(html).toContain('href="/onboarding/install"');
    expect(html).toContain('href="/onboarding/project"');
  });

  it("only offers project creation when no project is known", () => {
    const html = renderToStaticMarkup(createElement(KeyGonePanel, { projectId: null }));
    expect(html).not.toContain('href="/onboarding/install"');
    expect(html).toContain('href="/onboarding/project"');
  });
});
