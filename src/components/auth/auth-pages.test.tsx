// @vitest-environment node
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { DEVICE_LOGIN_TTL_MS } from "../../../convex/deviceLogins";
import AuthErrorPage from "@/app/(frontend)/auth/error/page";
import { CliLoginConfirm, TERMINAL_SAFETY } from "./cli-login-confirm";
import { BetterAuthForm, signedInDestination } from "./better-auth-form";
import { CHECK_EMAIL_PATH, checkEmailPath } from "./confirm-email";

const session = vi.hoisted(() => ({ current: { data: null as unknown, isPending: false } }));
vi.mock("@/lib/auth-client", () => ({ authClient: { useSession: () => session.current } }));

const address = vi.hoisted(() => ({ query: "code=BCDF-GHJK" }));

// What the terminal sign-in page reads from the backend and the address bar.
const terminal = vi.hoisted(() => ({ newProjectName: null as string | null, projects: [] as { _id: string; name: string; apiKeyLastUsedAt: number | null; canAdmin?: boolean }[] }));
vi.mock("next/navigation", async (original) => ({ ...(await original<typeof import("next/navigation")>()), useSearchParams: () => new URLSearchParams(address.query) }));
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

  it("tells someone whose Google or GitHub email already has an account to sign in the first way", () => {
    address.query = "error=account_not_linked";
    const html = renderToStaticMarkup(<AuthErrorPage />);
    address.query = "code=BCDF-GHJK";
    expect(html).toContain("You already have an account");
    expect(html).not.toContain("Start again and it usually works");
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

  it.each([
    ["", "/onboarding"],
    ["redirect_url=%2Fdashboard", "/onboarding"],
    ["redirect_url=%2Faccept-invitation%3Fid%3D1", "/accept-invitation?id=1"],
    ["redirect_url=%2Fdashboard%2Fp1%2Fruns", "/dashboard/p1/runs"],
  ])("takes someone who comes from sign-in (%s) and creates an account to %s", (query, start) => {
    const linkOn = (mode: "sign-in" | "sign-up", search: string) => {
      address.query = search;
      const html = renderToStaticMarkup(<BetterAuthForm mode={mode} />);
      address.query = "code=BCDF-GHJK";
      const other = mode === "sign-in" ? "sign-up" : "sign-in";
      return new URL(html.match(new RegExp(`href="(/${other}[^"]*)"`))![1].replaceAll("&amp;", "&"), "https://uncoil.test");
    };
    const signUp = linkOn("sign-in", query);
    // The sign-up form names the page it leads to in its own link back to sign-in.
    expect(linkOn("sign-up", signUp.search.slice(1)).searchParams.get("redirect_url")).toBe(start);
  });

  it("keeps a picked paid plan in the check-email address, and adds nothing else to it", () => {
    const picked = "/pricing/checkout?plan=pro&interval=annual";
    expect(new URL(checkEmailPath(picked), "https://uncoil.dev").searchParams.get("redirect_url")).toBe(picked);
    expect(checkEmailPath("/onboarding")).toBe(CHECK_EMAIL_PATH);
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

  it("says before anything is picked that a project needs an admin, and never starts from it", () => {
    terminal.newProjectName = null;
    terminal.projects = [{ ...projects[0], canAdmin: true }, { ...projects.find((project) => project._id === "p2")!, canAdmin: false }];
    const html = renderTerminalPage("p2");
    expect(html).toContain("Choose a project first");
    expect(html).toContain("Only an owner or admin of your workspace can make a key for Refund agent.");
    expect(html.match(/<input type="radio"[^>]*disabled=""/g)).toHaveLength(1);
  });
});
