import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

let settings: unknown;
vi.mock("convex/react", () => ({ useQuery: () => settings, useMutation: () => vi.fn() }));
vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));

import { SendRunButton, sendRunToEndpoint } from "./send-run-button";
import { RunEndpointPanel } from "./run-endpoint-panel";

const reply = (status: number, body: unknown) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

describe("sendRunToEndpoint", () => {
  it("names the host on success and never the address", async () => {
    expect(await sendRunToEndpoint("p1", "r1", reply(200, { ok: true, host: "hooks.example.com" }))).toEqual({ ok: true, message: "Sent to hooks.example.com" });
  });
  it("passes the reason through when the endpoint refuses", async () => {
    expect(await sendRunToEndpoint("p1", "r1", reply(502, { ok: false, error: "The address refused the message (401)." }))).toEqual({ ok: false, message: "The address refused the message (401)." });
  });
  it("falls back to a plain sentence on a network failure", async () => {
    const failing = (async () => { throw new Error("offline"); }) as unknown as typeof fetch;
    expect(await sendRunToEndpoint("p1", "r1", failing)).toEqual({ ok: false, message: "Could not send this run." });
  });
});

describe("SendRunButton and RunEndpointPanel", () => {
  it("points to settings when no endpoint is saved", () => {
    settings = { configured: false, host: null, signed: false };
    const html = renderToStaticMarkup(<SendRunButton projectId="p1" runId="r1" className="b" />);
    expect(html).toContain("/dashboard/p1/settings#run-endpoint");
  });
  it("offers the send button with the host in its tooltip once configured", () => {
    settings = { configured: true, host: "hooks.example.com", signed: true };
    const html = renderToStaticMarkup(<SendRunButton projectId="p1" runId="r1" className="b" />);
    expect(html).toContain("Send to endpoint");
    expect(html).toContain("hooks.example.com");
  });
  it("the settings panel shows host and signing state but keeps address and secret fields empty", () => {
    settings = { configured: true, host: "hooks.example.com", signed: true };
    const html = renderToStaticMarkup(<RunEndpointPanel projectId="p1" />);
    expect(html).toContain("hooks.example.com");
    expect(html).toContain("signed");
    expect(html).not.toMatch(/value="[^"]+"/);
    expect((html.match(/type="password"/g) ?? []).length).toBe(2);
  });
});
