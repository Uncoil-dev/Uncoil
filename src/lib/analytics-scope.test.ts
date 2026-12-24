import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CaptureResult } from "posthog-js";
import { analyticsScope, cleanAddress } from "./analytics-scope";
import { posthogOptions } from "./posthog-privacy";
import { BLOCKED_TAG_TYPES } from "./tag-manager";
import { GoogleTagManager } from "@/components/analytics/google-tag-manager";

// The real component runs against a small stand-in for the browser: its effects run at once.
vi.mock("react", async (original) => ({ ...(await original<typeof import("react")>()), useEffect: (effect: () => void) => { effect(); } }));
vi.mock("next/navigation", () => ({ usePathname: () => null }));
vi.mock("next/script", () => ({ default: () => null }));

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
    expect(readFileSync(join(root, "instrumentation-client.ts"), "utf8")).toContain("posthog.init(projectToken, posthogOptions(host, () => window.location))");
    expect(using(/startSessionRecording/)).toEqual([]);
  });
});

const ORIGIN = "https://eu.cloud.uncoil.dev";

function browser(start: string, referrer = "") {
  let url = new URL(start, ORIGIN);
  const scripts: { src: string }[] = [];
  const idle: (() => void)[] = [];
  const popstate: ((event: unknown) => void)[] = [];
  const pageshow: ((event: unknown) => void)[] = [];
  const history = {
    pushState: vi.fn((_state: unknown, _unused: string, next?: string) => { url = new URL(next!, url); }),
    replaceState: vi.fn((_state: unknown, _unused: string, next?: string) => { url = new URL(next!, url); }),
  };
  const location = {
    get href() { return url.href; }, get pathname() { return url.pathname; }, get search() { return url.search; }, get hostname() { return url.hostname; }, get origin() { return url.origin; },
    reload: vi.fn(), assign: vi.fn(), replace: vi.fn(),
  };
  const win = {
    document: { readyState: "complete", referrer, createElement: () => ({}), head: { appendChild: (script: { src: string }) => scripts.push(script) } },
    requestIdleCallback: (run: () => void) => idle.push(run),
    addEventListener: (type: string, listener: (event: unknown) => void) => { if (type === "popstate") popstate.push(listener); if (type === "pageshow") pageshow.push(listener); },
    location, history,
    clarity: vi.fn(),
    dataLayer: [] as Record<string, unknown>[],
    gtag: (...args: unknown[]) => { win.dataLayer.push({ gtag: args }); },
  };
  vi.stubGlobal("window", win);
  const render = () => { GoogleTagManager(); };
  const runIdle = () => idle.splice(0).forEach((run) => run());
  const blocked = () => win.dataLayer.findIndex((entry) => entry["gtm.blocklist"] === BLOCKED_TAG_TYPES);
  render();
  return { win, scripts, render, runIdle, blocked, show: (persisted: boolean) => pageshow.forEach((listener) => listener({ persisted })), back: (path: string) => {
    url = new URL(path, url);
    let stopped = false;
    for (const listener of popstate) if (!stopped) listener({ stopImmediatePropagation: () => { stopped = true; } });
  } };
}

describe("tag manager", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("never loads on a customer page", () => {
    const { scripts, runIdle } = browser("/dashboard/p1/runs/r1");
    runIdle();
    expect(scripts).toEqual([]);
  });

  it("blocks every tag that is not Google's on a counts page, ahead of events already waiting", () => {
    const { win, scripts, runIdle, blocked } = browser("/sign-up");
    win.dataLayer.push({ event: "analytics_consent_granted" });
    runIdle();
    expect(scripts).toHaveLength(1);
    expect(blocked()).toBe(0);
    expect(win.dataLayer.at(-1)?.event).toBe("gtm.js");
  });

  it("blocks Google's automatic tracking, which reports full addresses, on a counts page", () => {
    const { win, runIdle } = browser("/sign-in?redirect_url=%2Fdashboard%2Fp1%2Fruns%2Fr1");
    runIdle();
    expect(win.dataLayer[0]["gtm.blocklist"]).toEqual(expect.arrayContaining(["ogt_auto_events", "ogt_1p_data_v2", "ccd_em_form", "ccd_em_page_view", "ccd_em_outbound_click", "ccd_em_download", "ccd_em_scroll", "ccd_em_site_search", "ccd_em_video"]));
  });

  it.each([
    ["/demo/project", "/demo/project?range=7d"],
    ["/onboarding/install", "/onboarding/install?range=7d"],
    ["/onboarding/install", "/sign-in?redirect_url=%2Fdashboard%2Fp1"],
  ])("finishes a full page load from %s that the new page would have cancelled", (from, tidied) => {
    const { win, runIdle, show } = browser(from);
    const { replaceState } = win.history;
    runIdle();
    show(true);
    win.history.pushState(null, "", "/dashboard/p1/costs");
    win.history.replaceState(null, "", tidied);
    expect(replaceState).not.toHaveBeenCalled();
    expect(win.location.assign.mock.calls).toEqual([[`${ORIGIN}/dashboard/p1/costs`]]);
    show(false);
    expect(win.location.reload).not.toHaveBeenCalled();
    // Back restores the old document with the next page on screen.
    show(true);
    expect(win.location.reload).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["/demo/project/tracing", "/demo/project/tracing?trace=run_secret"],
    ["/demo/project/sessions?range=7d", "/demo/project/sessions?id=run_secret"],
    ["/onboarding/install", "/onboarding/install?trace=run_secret"],
  ])("keeps an item opened during the load off the address of the page being left, %s", (from, opened) => {
    const { win, runIdle } = browser(from);
    const { pushState, replaceState } = win.history;
    runIdle();
    win.history.pushState(null, "", "/dashboard/p1/tracing");
    win.history.pushState(null, "", opened);
    win.history.replaceState(null, "", opened);
    expect(pushState).not.toHaveBeenCalled();
    expect(replaceState).not.toHaveBeenCalled();
    expect(win.location.assign.mock.calls).toEqual([[`${ORIGIN}/dashboard/p1/tracing`]]);
    expect(win.location.replace).not.toHaveBeenCalled();
    expect(JSON.stringify(win.dataLayer)).not.toContain("run_secret");
  });

  it("follows a second link while the first is loading, also back to the page being left", () => {
    const { win, runIdle } = browser("/demo/project/tracing?range=7d");
    runIdle();
    for (const link of ["/dashboard/p1/tracing", "/dashboard/p1/costs", "/demo/project/tracing"]) win.history.pushState({ __NA: true }, "", link);
    expect(win.location.assign.mock.calls.map(([url]) => url)).toEqual([`${ORIGIN}/dashboard/p1/tracing`, `${ORIGIN}/dashboard/p1/costs`, `${ORIGIN}/demo/project/tracing`]);
  });

  it.each(["push", "back"])("lets a page change its own address again after a stopped load and a %s", (move) => {
    const { win, runIdle, back } = browser("/onboarding/install");
    const { replaceState } = win.history;
    runIdle();
    win.history.pushState(null, "", "/dashboard/p1");
    if (move === "push") win.history.pushState(null, "", "/sign-up");
    else back("/sign-up");
    win.history.replaceState(null, "", "/sign-up?plan=pro");
    expect(replaceState).toHaveBeenCalledTimes(1);
    expect(win.location.search).toBe("?plan=pro");
  });

  it("loads the whole container on a public page", () => {
    const { scripts, runIdle, blocked } = browser("/pricing?utm_source=x", "https://www.google.com/");
    runIdle();
    expect(scripts).toHaveLength(1);
    expect(blocked()).toBe(-1);
  });

  it.each([
    ["/cloud?next=%2Fdashboard%2Fp1%2Fruns%2Fr1%3Fq%3Dtext", ""],
    ["/demo/project", `${ORIGIN}/dashboard/p1/runs/r1?q=text`],
  ])("keeps app addresses from the tags on %s", (path, referrer) => {
    const { win, runIdle, blocked } = browser(path, referrer);
    win.dataLayer.push({ event: "waiting" });
    runIdle();
    expect(blocked()).toBe(0);
    expect((win.dataLayer[1].gtag as unknown[])[0]).toBe("set");
    expect(win.dataLayer[2]).toEqual({ event: "waiting" });
    expect(JSON.stringify(win.dataLayer)).not.toMatch(/p1|r1|text/);
  });

  it("drops a load that was waiting when the visitor moves to a customer page", () => {
    const { win, scripts, render, runIdle } = browser("/onboarding/install");
    win.history.pushState(null, "", "/dashboard/p1");
    render();
    runIdle();
    expect(scripts).toEqual([]);
  });

  it("turns a move to a stricter page into a full page load the loaded tags never see", () => {
    for (const [from, to] of [["/demo/project", "/dashboard/p1/runs/r1"], ["/pricing", "/tools/log-scrubber"], ["/onboarding/install", "/dashboard/p1/runs/r1"], ["/", "/cloud?next=%2Fdashboard%2Fp1"]]) {
      const { win, runIdle } = browser(from);
      const { pushState, replaceState } = win.history;
      runIdle();
      win.history.pushState(null, "", to);
      expect(pushState).not.toHaveBeenCalled();
      expect(replaceState).not.toHaveBeenCalled();
      expect(win.clarity).toHaveBeenCalledWith("stop");
      expect(win.location.assign).toHaveBeenCalledWith(`${ORIGIN}${to}`);
      // A redirect during the load goes on with it instead of replacing the page being left.
      win.history.replaceState(null, "", to);
      expect(win.location.assign).toHaveBeenCalledTimes(2);
      expect(win.location.replace).not.toHaveBeenCalled();
    }
  });

  it("leaves moves between equally open pages to the router", () => {
    const { win, runIdle } = browser("/pricing");
    const { pushState } = win.history;
    runIdle();
    win.history.pushState(null, "", "/blog?page=2");
    expect(pushState).toHaveBeenCalledTimes(1);
    expect(win.location.assign).not.toHaveBeenCalled();
  });

  it("records nothing after a customer page was open, and reloads when the back button returns to it", () => {
    const { win, render, runIdle, blocked, back } = browser("/dashboard/p1");
    win.history.pushState(null, "", "/demo/project");
    render();
    runIdle();
    expect(blocked()).toBe(0);
    const tag = vi.fn();
    win.addEventListener("popstate", tag);
    back("/dashboard/p1");
    expect(tag).not.toHaveBeenCalled();
    expect(win.location.reload).toHaveBeenCalledTimes(1);
  });
});

describe("back to an address with an id in it", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("gives the tags the clean address before they see the page", () => {
    const { win, runIdle, back } = browser("/sign-in?redirect_url=%2Fdashboard%2Fp1%2Fruns%2Fr1");
    win.history.pushState({}, "", "/sign-up");
    runIdle();
    win.dataLayer.length = 0;
    back("/sign-in?redirect_url=%2Fdashboard%2Fp1%2Fruns%2Fr1");
    expect(win.dataLayer).toContainEqual({ gtag: ["set", expect.objectContaining({ page_location: `${ORIGIN}/sign-in` })] });
  });
});

describe("addresses", () => {
  const page = { hostname: "eu.cloud.uncoil.dev", origin: ORIGIN };
  it.each([
    ["/dashboard/p1/runs/r1?q=text#x", "/dashboard"],
    ["https://www.uncoil.dev/share/token", "https://www.uncoil.dev/share"],
    ["/sign-in?redirect_url=%2Fdashboard%2Fp1%3Fq%3Dtext", "/sign-in"],
    ["/sign-up?utm_source=news&redirect_url=%2Fdashboard", "/sign-up?utm_source=news"],
    ["https://www.uncoil.dev/cloud?next=%2Fshare%2Ftoken&utm_source=x", "https://www.uncoil.dev/cloud?utm_source=x"],
    ["/pricing?plan=pro#faq", "/pricing?plan=pro#faq"],
    ["https://example.com/dashboard/p1", "https://example.com/dashboard/p1"],
    ["email", "email"],
  ])("cleans %s", (from, to) => expect(cleanAddress(from, page)).toBe(to));
});

describe("PostHog events", () => {
  const run = "/dashboard/proj_1/users/ada@example.com";
  const page = (pathname: string) => ({ pathname, hostname: "eu.cloud.uncoil.dev", origin: "https://eu.cloud.uncoil.dev" });
  const send = (pathname: string, event: Partial<CaptureResult>) => {
    const hook = posthogOptions("https://eu.i.posthog.com", () => page(pathname)).before_send as (event: CaptureResult) => CaptureResult | null;
    return hook({ uuid: "1", properties: {}, ...event } as CaptureResult);
  };

  it("keeps screen recording and console capture off", () => {
    const config = posthogOptions("https://eu.i.posthog.com", () => page("/"));
    expect(config.disable_session_recording).toBe(true);
    expect(config.advanced_disable_flags).toBe(true);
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
    const hook = posthogOptions("https://eu.i.posthog.com", () => page(current)).before_send as (event: CaptureResult) => CaptureResult | null;
    const click = { uuid: "1", event: "$autocapture", properties: { $el_text: "Start free", title: "Pricing" } } as CaptureResult;
    expect(hook(click)?.properties).toEqual(click.properties);
    current = run;
    hook(click);
    current = "/demo/project";
    expect(hook(click)).toBeNull();
  });
});
