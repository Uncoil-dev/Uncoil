import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { prewarmRules } from "./cloud-prewarm";
import { afterLoad, LOAD_WAIT_MS } from "./home/after-load";
import { loopWhileVisible } from "./landing/dither-ember";

const SRC = new URL("../../", import.meta.url);

/** Every package a source file brings into the browser, through its own files' imports, lazy ones included. */
function packagesBehind(file: string) {
  const packages = new Set<string>();
  const seen = new Set<string>();
  const visit = (url: URL) => {
    if (seen.has(url.href)) return;
    seen.add(url.href);
    const source = readFileSync(url, "utf8");
    const names = [...source.matchAll(/^(?:import|export) (?!type)[^;]*?from "([^"]+)"/gm), ...source.matchAll(/import\("([^"]+)"\)/g)].map((m) => m[1]);
    for (const name of names) {
      if (!/^(@\/|\.)/.test(name)) {
        packages.add(name);
        continue;
      }
      const base = name.startsWith("@/") ? new URL(name.slice(2), SRC) : new URL(name, url);
      const found = [base.href, `${base.href}.tsx`, `${base.href}.ts`].find((href) => /\.tsx?$/.test(href) && existsSync(fileURLToPath(href)));
      if (found) visit(new URL(found));
    }
  };
  visit(new URL(file, SRC));
  return packages;
}

describe("page load budget", () => {
  it("keeps the dashboard's graph library off the homepage", () => {
    const packages = packagesBehind("components/marketing/home/home-page.tsx");
    expect(packages).toContain("framer-motion");
    expect(packages).not.toContain("@xyflow/react");
  });

  it("does not prerender the cloud page during page load", () => {
    expect(prewarmRules.prerender.every((rule) => rule.eagerness !== "eager" && rule.eagerness !== "immediate")).toBe(true);
  });

  it("loads the tag manager after the page is idle", () => {
    const source = readFileSync(new URL("../../lib/tag-manager.ts", import.meta.url), "utf8");
    expect(source).toContain("requestIdleCallback");
  });

  it("defaults to the Uncoil tag manager container, never the retired one", () => {
    const source = readFileSync(new URL("../analytics/google-tag-manager.tsx", import.meta.url), "utf8");
    expect(source).toContain('"GTM-ML988J2S"');
    expect(source).not.toContain("GTM-TQS6MZ2P");
  });

  it("imports the smooth scroll library lazily", () => {
    const source = readFileSync(new URL("./landing/smooth-scroll.tsx", import.meta.url), "utf8");
    expect(source).not.toMatch(/^import .* from "lenis"/m);
    expect(source).toContain('import("lenis")');
  });

  describe("what waits for the page to load", () => {
    function stubPage(readyState: string) {
      vi.useFakeTimers();
      const page = new EventTarget();
      vi.stubGlobal("window", page);
      vi.stubGlobal("document", { readyState });
      return page;
    }

    afterEach(() => {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    });

    it("starts at the load event, once", () => {
      const page = stubPage("interactive");
      const run = vi.fn();
      afterLoad(run);
      expect(run).not.toHaveBeenCalled();
      page.dispatchEvent(new Event("load"));
      vi.advanceTimersByTime(LOAD_WAIT_MS * 2);
      expect(run).toHaveBeenCalledTimes(1);
    });

    it("starts anyway when a stuck file keeps the page from loading", () => {
      stubPage("interactive");
      const run = vi.fn();
      afterLoad(run);
      vi.advanceTimersByTime(LOAD_WAIT_MS);
      expect(run).toHaveBeenCalledTimes(1);
    });

    it("never starts after it is cancelled", () => {
      const page = stubPage("interactive");
      const run = vi.fn();
      afterLoad(run)();
      page.dispatchEvent(new Event("load"));
      vi.advanceTimersByTime(LOAD_WAIT_MS);
      expect(run).not.toHaveBeenCalled();
    });
  });

  describe("dither glow animation", () => {
    let frames: FrameRequestCallback[] = [];
    let report: (...visible: boolean[]) => void = () => {};

    function stubBrowser() {
      frames = [];
      vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => frames.push(cb));
      vi.stubGlobal("cancelAnimationFrame", (id: number) => { frames[id - 1] = () => {}; });
      vi.stubGlobal("IntersectionObserver", class {
        constructor(cb: (entries: { isIntersecting: boolean }[]) => void) { report = (...visible) => cb(visible.map((isIntersecting) => ({ isIntersecting }))); }
        observe() {}
        disconnect() {}
      });
    }

    function runFrames(count: number) {
      for (let i = 0; i < count; i++) {
        const pending = frames;
        frames = [];
        pending.forEach((cb) => cb(i * 16));
      }
    }

    afterEach(() => vi.unstubAllGlobals());

    it("draws no frames while the glow is off screen", () => {
      stubBrowser();
      const draw = vi.fn();
      loopWhileVisible({} as Element, draw);
      runFrames(5);
      expect(draw).not.toHaveBeenCalled();
    });

    it("animates once on screen and stops again after it scrolls away", () => {
      stubBrowser();
      const draw = vi.fn();
      loopWhileVisible({} as Element, draw);
      report(true);
      runFrames(3);
      expect(draw).toHaveBeenCalledTimes(3);
      report(false);
      runFrames(3);
      expect(draw).toHaveBeenCalledTimes(3);
    });

    it("follows the latest visibility when changes arrive together", () => {
      stubBrowser();
      const draw = vi.fn();
      loopWhileVisible({} as Element, draw);
      report(false, true);
      runFrames(2);
      expect(draw).toHaveBeenCalledTimes(2);
    });
  });
});
