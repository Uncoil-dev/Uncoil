// @vitest-environment node
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { DEVICE_LOGIN_TTL_MS } from "../../../convex/deviceLogins";
import AuthErrorPage from "@/app/(frontend)/auth/error/page";
import { CliLoginConfirm, TERMINAL_SAFETY } from "./cli-login-confirm";
import { signedInDestination } from "./better-auth-form";
import { CHECK_EMAIL_PATH, ConfirmEmail } from "./confirm-email";

const session = vi.hoisted(() => ({ current: { data: null as unknown, isPending: false } }));
vi.mock("@/lib/auth-client", () => ({ authClient: { useSession: () => session.current } }));

// What the terminal sign-in page reads from the backend and the address bar.
const terminal = vi.hoisted(() => ({ newProjectName: null as string | null, projects: [] as { _id: string; name: string; apiKeyLastUsedAt: number | null }[] }));
vi.mock("next/navigation", async (original) => ({ ...(await original<typeof import("next/navigation")>()), useSearchParams: () => new URLSearchParams("code=BCDF-GHJK") }));
vi.mock("@/hooks/use-convex-auth-readiness", () => ({ useConvexAuthReadiness: () => ({ status: "authenticated" }) }));
vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  return {
    useQuery: (query: Parameters<typeof getFunctionName>[0]) =>
      getFunctionName(query) === "deviceLogins:lookup" ? { state: "pending", userCode: "BCDF-GHJK", newProjectName: terminal.newProjectName } : terminal.projects,
    useMutation: () => () => Promise.resolve(null),
    useAction: () => () => Promise.resolve(null),
  };
});

function renderTerminalPage(waitingFor: string | null) {
  const stored = waitingFor ? JSON.stringify({ projectId: waitingFor, at: Date.now() }) : null;
  vi.stubGlobal("window", { localStorage: { getItem: () => stored } });
  const html = renderToStaticMarkup(<CliLoginConfirm />);
  vi.unstubAllGlobals();
  return html;
}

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

  it("tells a new email sign-up which address to confirm, with a resend and a way to start over", () => {
    session.current = { data: { user: { email: "kb@uncoil.dev", emailVerified: false } }, isPending: false };
    const html = renderToStaticMarkup(<ConfirmEmail />);
    expect(html).toContain("kb@uncoil.dev");
    expect(html).toContain("Send the email again");
    expect(html).toContain("Wrong email? Start over");
    expect(html).not.toMatch(/CONVEX|Request ID/);
  });

  it("asks a signed-out visitor on the confirm screen to sign in", () => {
    session.current = { data: null, isPending: false };
    expect(renderToStaticMarkup(<ConfirmEmail />)).toContain('href="/sign-in"');
  });

  it("keeps an unconfirmed sign-up on the check-email page, while sign-in still goes into the app", () => {
    expect(signedInDestination({ emailVerified: false }, "/onboarding", "sign-up")).toBe(CHECK_EMAIL_PATH);
    expect(signedInDestination({ emailVerified: true }, "/onboarding", "sign-up")).toBe("/onboarding");
    expect(signedInDestination({ emailVerified: false }, "/dashboard", "sign-in")).toBe("/dashboard");
  });
});

describe("terminal sign-in opened while a setup page is waiting", () => {
  const projects = [{ _id: "p1", name: "Old bot", apiKeyLastUsedAt: null }, { _id: "p2", name: "Refund agent", apiKeyLastUsedAt: null }];

  it("starts on the project the setup page is for", () => {
    terminal.newProjectName = null;
    terminal.projects = projects;
    const html = renderTerminalPage("p2");
    expect(html).toContain("Connect to Refund agent");
    expect(html).toContain("Your setup page is waiting");
  });

  it("warns when the chosen destination is not that project", () => {
    terminal.newProjectName = "my-repo";
    terminal.projects = projects;
    const html = renderTerminalPage("p2");
    expect(html).toContain("Create my-repo and connect");
    expect(html).toContain("Your setup page is waiting for Refund agent.");
  });

  it("picks nothing for a project this account cannot open, or one that already has data", () => {
    terminal.newProjectName = null;
    terminal.projects = projects;
    expect(renderTerminalPage("someone-elses")).toContain("Choose a project first");
    terminal.projects = [{ _id: "p2", name: "Refund agent", apiKeyLastUsedAt: 1 }];
    const html = renderTerminalPage("p2");
    expect(html).toContain("Choose a project first");
    expect(html).not.toContain("setup page is waiting");
  });
});
