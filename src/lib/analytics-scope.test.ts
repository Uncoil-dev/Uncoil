import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { CaptureResult } from "posthog-js";
import { analyticsScope, type AnalyticsScope } from "./analytics-scope";
import { posthogPrivacyConfig } from "./posthog-privacy";
import { BLOCKED_TAG_TYPES, leaveLooserTagManager, scheduleTagManager } from "./tag-manager";

const root = process.cwd();
const files = (dir: string): string[] => readdirSync(join(root, dir), { recursive: true, encoding: "utf8" })
  .map((file) => join(dir, file).replaceAll("\\", "/"));

/** Every page under the app folder as a path, for example /dashboard/x/runs/x. */
const routes = files("src/app/(frontend)").filter((file) => file.endsWith("/page.tsx"))
  .map((file) => relative("src/app/(frontend)", file).replaceAll("\\", "/").replace(/\/?page\.tsx$/, ""))
  .map((path) => `/${path.split("/").filter((part) => part && !/^\(.*\)$/.test(part) && !part.startsWith("[[")).map((part) => part.replace(/^\[.*\]$/, "x")).join("/")}`);

describe("which pages run analytics", () => {
  it("runs no tag manager on any page with customer data", () => {
    const customer = routes.filter((path) => /^\/(dashboard|dash|share|admin|cli|accept-invitation|reset-password|health-report\/r)(\/|$)/.test(path));
    expect(customer.length).toBeGreaterThan(80);
    expect(customer.filter((path) => analyticsScope(path) !== "none")).toEqual([]);
  });

  it("counts visits without recording on sign-up, setup and free tools", () => {
    const counted = routes.filter((path) => /^\/(sign-in|sign-up|onboarding|pricing\/checkout|tools\/.+)(\/|$)/.test(path));
    expect(counted.length).toBeGreaterThan(20);
    expect(counted.filter((path) => analyticsScope(path) !== "counts")).toEqual([]);
  });

  it("keeps public pages and the sample project as they were", () => {
    for (const path of ["/", "/pricing", "/blog/x", "/tools", "/demo/project/tracing", "/health-report", "/dashboards-guide"]) expect(analyticsScope(path)).toBe("full");
  });

  it("has one place that loads each analytics script", () => {
    const sources = [...files("src"), "instrumentation-client.ts"].filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file)).map((file) => [file, readFileSync(join(root, file), "utf8")] as const);
    const using = (pattern: RegExp) => sources.filter(([, text]) => pattern.test(text)).map(([file]) => file).sort();
    // google-analytics.tsx is an unused direct GA4 tag; mounting it would bypass the page rules.
    expect(using(/googletagmanager\.com|clarity\.ms/)).toEqual(["src/components/analytics/google-analytics.tsx", "src/lib/tag-manager.ts"]);
    expect(using(/from ["'].*\/google-analytics["']/).filter((file) => file !== "src/components/analytics/google-analytics.tsx")).toEqual([]);
    expect(using(/posthog\.init\(/)).toEqual(["instrumentation-client.ts"]);
    expect(readFileSync(join(root, "instrumentation-client.ts"), "utf8")).toContain("...posthogPrivacyConfig(");
    expect(using(/startSessionRecording/)).toEqual([]);
  });
});

function fakeWindow() {
  const scripts: { src: string }[] = [];
  const idle: (() => void)[] = [];
  const win = {
    document: { readyState: "complete", createElement: () => ({}), head: { appendChild: (script: { src: string }) => scripts.push(script) } },
    requestIdleCallback: (run: () => void) => idle.push(run),
    location: { reload: vi.fn() },
    clarity: vi.fn(),
    dataLayer: [] as Record<string, unknown>[],
  };
  const visit = (scope: AnalyticsScope) => {
    leaveLooserTagManager(win as never, scope);
    return scheduleTagManager(win as never, "GTM-TEST", scope);
  };
  return { win, scripts, visit, runIdle: () => idle.splice(0).forEach((run) => run()) };
}

describe("tag manager", () => {
  it("never loads on a customer page", () => {
    const { scripts, visit, runIdle } = fakeWindow();
    visit("none");
    runIdle();
    expect(scripts).toEqual([]);
  });

  it("blocks every tag that is not Google's before the container starts on a counts page", () => {
    const { win, scripts, visit, runIdle } = fakeWindow();
    visit("counts");
    runIdle();
    expect(scripts).toHaveLength(1);
    expect(win.dataLayer[0]).toEqual({ "gtm.blocklist": BLOCKED_TAG_TYPES });
    expect(win.dataLayer[1].event).toBe("gtm.js");
  });

  it("loads the whole container on a public page", () => {
    const { win, visit, runIdle } = fakeWindow();
    visit("full");
    runIdle();
    expect(win.dataLayer.some((entry) => "gtm.blocklist" in entry)).toBe(false);
  });

  it("drops a load that was waiting when the visitor moves to a customer page", () => {
    const { win, scripts, visit, runIdle } = fakeWindow();
    visit("counts")();
    visit("none");
    runIdle();
    expect(scripts).toEqual([]);
    expect(win.location.reload).not.toHaveBeenCalled();
  });

  it.each([["full", "none"], ["full", "counts"], ["counts", "none"]] as const)("stops recording and reloads when moving from %s to %s", async (from, to) => {
    const { win, visit, runIdle } = fakeWindow();
    visit(from);
    runIdle();
    visit(to);
    expect(win.clarity).toHaveBeenCalledWith("stop");
    await Promise.resolve();
    expect(win.location.reload).toHaveBeenCalledTimes(1);
  });
});

describe("PostHog events", () => {
  const run = "/dashboard/proj_1/users/ada@example.com";
  const page = (pathname: string) => ({ pathname, hostname: "eu.cloud.uncoil.dev", origin: "https://eu.cloud.uncoil.dev" });
  const send = (pathname: string, event: Partial<CaptureResult>) => {
    const hook = posthogPrivacyConfig(() => page(pathname)).before_send as (event: CaptureResult) => CaptureResult | null;
    return hook({ uuid: "1", properties: {}, ...event } as CaptureResult);
  };

  it("keeps screen recording and console capture off", () => {
    const config = posthogPrivacyConfig(() => page("/"));
    expect(config.disable_session_recording).toBe(true);
    const prepare = config.prepare_external_dependency_script!;
    for (const name of ["logs", "recorder", "posthog-recorder", "lazy-recorder"]) expect(prepare({ src: `https://eu-assets.i.posthog.com/static/${name}.js?v=1` } as HTMLScriptElement)).toBeNull();
    const errors = { src: "https://eu-assets.i.posthog.com/static/exception-autocapture.js?v=1" } as HTMLScriptElement;
    expect(prepare(errors)).toBe(errors);
  });

  it.each(["$autocapture", "$rageclick", "$dead_click", "$copy_autocapture", "$$heatmap", "$snapshot", "$web_vitals"])("drops %s inside the app", (event) => {
    expect(send(run, { event, properties: { $el_text: "customer text" } })).toBeNull();
  });

  it("sends product events and page views with shortened addresses", () => {
    const url = `https://eu.cloud.uncoil.dev${run}?q=customer+text`;
    for (const event of ["span_comment_added", "$pageview"]) {
      const sent = send(run, { event, properties: { token: "t", title: "customer text", $current_url: url, $pathname: run, $referrer: "https://www.google.com/", $set_once: { $initial_current_url: url } }, $set_once: { $initial_pathname: run } });
      expect(sent?.properties).toEqual({ token: "t", $current_url: "https://eu.cloud.uncoil.dev/dashboard", $pathname: "/dashboard", $referrer: "https://www.google.com/", $set_once: { $initial_current_url: "https://eu.cloud.uncoil.dev/dashboard" } });
      expect(sent?.$set_once).toEqual({ $initial_pathname: "/dashboard" });
    }
  });

  it("keeps the sign-up event whole", () => {
    expect(send("/sign-up", { event: "sign_up", properties: { method: "email", $pathname: "/sign-up" } })?.properties).toEqual({ method: "email", $pathname: "/sign-up" });
  });

  it("sends an error's type and stack without its message", () => {
    const sent = send(run, { event: "$exception", properties: { $exception_message: "customer text", $exception_steps: ["customer text"], $exception_list: [{ type: "SyntaxError", value: "customer text", stacktrace: { frames: [] } }] } });
    expect(JSON.stringify(sent)).not.toContain("customer text");
    expect(sent?.properties.$exception_list[0].type).toBe("SyntaxError");
  });

  it("leaves public pages alone, and stays limited after a visit to the app", () => {
    let current = "/pricing";
    const hook = posthogPrivacyConfig(() => page(current)).before_send as (event: CaptureResult) => CaptureResult | null;
    const click = { uuid: "1", event: "$autocapture", properties: { $el_text: "Start free", title: "Pricing" } } as CaptureResult;
    expect(hook(click)?.properties).toEqual(click.properties);
    current = run;
    hook(click);
    current = "/demo/project";
    expect(hook(click)).toBeNull();
  });
});
