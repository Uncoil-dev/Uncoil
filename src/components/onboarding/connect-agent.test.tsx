import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ConnectAgent, installSteps } from "./connect-agent";

const HIDDEN = "x".repeat(24);
const apiKey = `uncoil_sk_live_eu_${HIDDEN}`;
const render = (props: Partial<Parameters<typeof ConnectAgent>[0]> = {}) =>
  renderToStaticMarkup(createElement(ConnectAgent, { projectId: "p1", apiKey: "", sdk: null, tab: "agent", onTab: () => {}, onPickSdk: () => {}, onCopied: () => {}, ...props }));

afterEach(() => vi.unstubAllEnvs());

describe("with a coding agent", () => {
  it("never puts the one-time key on the page, and says the copied prompt has it", () => {
    const html = render({ apiKey });
    expect(html).toContain("Your key is inside, so paste it nowhere else.");
    expect(html).toContain("Saves your key in .env.local");
    expect(html).toContain("UNCOIL_API_KEY=uncoil_sk_live_eu_••••");
    expect(html).not.toContain(HIDDEN);
  });

  it("says it signs you in when this tab has no key", () => {
    const html = render();
    expect(html).toContain("Signs you in in the browser");
    expect(html).toContain("You approve one sign-in in your browser.");
    expect(html).not.toContain("Your key is hidden here");
  });

  it("says nothing about the key, and copies nothing, until it knows whether there is one", () => {
    const html = render({ ready: false });
    expect(html).not.toContain("Signs you in");
    expect(html).not.toContain("You approve one sign-in");
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>(?:(?!<\/button>).)*Copy setup prompt/);
  });
});

describe("by hand", () => {
  it("opens on the language saved on the project, else on Python", () => {
    const pressed = (sdk: "typescript" | null) => render({ tab: "hand", sdk }).match(/aria-pressed="true"[^>]*>([^<]+)</)?.[1];
    expect(pressed("typescript")).toBe("TypeScript");
    expect(pressed(null)).toBe("Python");
  });

  it("shows both things to copy, and offers the key alone only while this tab has it", () => {
    const html = render({ tab: "hand", apiKey });
    expect(html).toContain("Install Uncoil and sign in");
    expect(html).toContain("Mark your agent and its tools");
    expect(html).toContain("Copy key");
    expect(html).not.toContain(HIDDEN);
    const without = render({ tab: "hand" });
    expect(without).not.toContain("Copy key");
    expect(without).toContain('href="/dashboard/p1/api-keys"');
  });

  it("adds the region or a self-hosted address to the sign-in, and leaves the note about the key out of the copy", () => {
    expect(installSteps("python").copy).toBe('pip install "uncoil-sdk[login]"\nuncoil login');
    expect(installSteps("python").shown).toContain("# saves your key in .env.local");
    expect(installSteps("nextjs").copy).toBe("npm install @uncoil.dev/sdk\nnpx @uncoil.dev/sdk login");
    vi.stubEnv("NEXT_PUBLIC_UNCOIL_REGION", "us");
    expect(installSteps("typescript")).toEqual({ copy: "npm install @uncoil.dev/sdk\nnpx @uncoil.dev/sdk login --region us", shown: "npm install @uncoil.dev/sdk\nnpx @uncoil.dev/sdk login --region us" });
  });
});
