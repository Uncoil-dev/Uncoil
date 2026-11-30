import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { WaitingLinks, supportMailto } from "./waiting-links";

const render = (elapsed: number, projectId = "p1") => renderToStaticMarkup(createElement(WaitingLinks, { elapsed, projectId }));

describe("WaitingLinks", () => {
  it("opens the sample trace in a new tab so the listening page stays open", () => {
    const link = render(30).match(/<a [^>]*href="\/demo"[^>]*>/)?.[0] ?? "";
    expect(link).toContain('target="_blank"');
    expect(link).toContain('rel="noopener noreferrer"');
  });

  it("shows the sample trace and support links only after a wait", () => {
    expect(render(0)).not.toContain('href="/demo"');
    expect(render(0)).not.toContain("mailto:");
    expect(render(120)).toContain("mailto:support@uncoil.dev");
  });

  it("points to the first-trace troubleshooting guide in a new tab once the wait passes a minute", () => {
    expect(render(59)).not.toContain('href="/docs/troubleshooting"');
    const link = render(60).match(/<a [^>]*href="\/docs\/troubleshooting"[^>]*>/)?.[0] ?? "";
    expect(link).toContain('target="_blank"');
    expect(link).toContain('rel="noopener noreferrer"');
  });

  it("prefills the support email with the project id and region", () => {
    const href = render(120).match(/href="(mailto:[^"]*)"/)?.[1].replace(/&amp;/g, "&") ?? "";
    const params = new URLSearchParams(href.split("?")[1]);
    expect(params.get("body")).toContain("Project ID: p1");
    expect(params.get("body")).toMatch(/Region: \S+/);
    expect(supportMailto("", "EU")).toContain(encodeURIComponent("Project ID: unknown"));
  });

  it("skips to the project's tracing page, or the dashboard without a project", () => {
    expect(render(0)).toContain('href="/dashboard/p1/tracing"');
    expect(render(0, "")).toContain('href="/dashboard"');
  });
});
