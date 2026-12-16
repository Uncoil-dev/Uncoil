"use client";

import { useCallback, useEffect, useState } from "react";
import { isChunkLoadFailure, isNewBuild } from "@/lib/build-version";

const LOADED_BUILD = process.env.NEXT_PUBLIC_BUILD_ID;
const CHECK_EVERY_MS = 5 * 60 * 1000;

/**
 * Tells someone with an old tab open that a newer version is live. It never reloads by itself, so
 * nothing typed into a form is lost; one click on Refresh loads the new build. The check runs every
 * few minutes while the tab is visible and again when the tab regains focus. A script chunk that
 * 404s after a deploy shows the same prompt.
 */
export function UpdatePrompt() {
  const [ready, setReady] = useState(false);

  const check = useCallback(async () => {
    if (!LOADED_BUILD || document.visibilityState !== "visible") return;
    try {
      const response = await fetch("/api/build-id", { cache: "no-store" });
      if (!response.ok) return;
      const body: { id?: unknown } = await response.json();
      if (isNewBuild(LOADED_BUILD, body.id)) setReady(true);
    } catch {
      // Offline or the server is restarting: try again at the next check.
    }
  }, []);

  useEffect(() => {
    const timer = window.setInterval(check, CHECK_EVERY_MS);
    const onVisible = () => void check();
    const onChunkFailure = (event: ErrorEvent | PromiseRejectionEvent) => {
      if (isChunkLoadFailure("reason" in event ? event.reason : event.error ?? event.message)) setReady(true);
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    window.addEventListener("error", onChunkFailure);
    window.addEventListener("unhandledrejection", onChunkFailure);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
      window.removeEventListener("error", onChunkFailure);
      window.removeEventListener("unhandledrejection", onChunkFailure);
    };
  }, [check]);

  if (!ready) return null;
  return (
    <div role="status" className="fixed inset-x-3 bottom-3 z-[100] flex items-center justify-between gap-4 border-2 border-[#eceae3] bg-[#090909] px-4 py-3 font-mono text-xs text-[#eceae3] shadow-[5px_5px_0_0_#f4d44d] sm:inset-x-auto sm:right-5 sm:bottom-5 sm:w-[24rem]">
      <span>A new version of Uncoil is ready.</span>
      <button type="button" onClick={() => window.location.reload()} className="shrink-0 cursor-pointer bg-[#f4d44d] px-3 py-1.5 font-medium uppercase tracking-[0.14em] text-[#090909]">
        Refresh
      </button>
    </div>
  );
}
