import { readKeptRun, type KeptRun } from "./kept-run";

/** The app's page that saves a kept run. The hash says that a run is on its way from the page that opened it. */
export const KEEP_PATH = "/onboarding/keep";
export const KEEP_ARRIVING = "#new";
const STORAGE_KEY = "uncoil.keptRun";
const READY = "uncoil:keep-ready";
const RUN = "uncoil:kept-run";

/** Gives the run to the app page this page opened, and to no other page. Returns a function that stops waiting for it. */
export function sendWhenReady(run: KeptRun, target: () => Window | null, origin: string) {
  const onMessage = (event: MessageEvent) => {
    if (event.origin !== origin || event.source !== target() || event.data !== READY) return;
    target()?.postMessage({ type: RUN, run }, origin);
  };
  window.addEventListener("message", onMessage);
  return () => window.removeEventListener("message", onMessage);
}

/** Asks the page that opened this one for its run. Only runs from `origin`, our public site, are read. */
export function receiveKeptRun(origin: string, onRun: (run: KeptRun) => void) {
  const opener = window.opener as Window | null;
  if (!opener) return () => undefined;
  const onMessage = (event: MessageEvent) => {
    if (event.origin !== origin || event.source !== opener || event.data?.type !== RUN) return;
    const run = readKeptRun(event.data.run);
    if (run) onRun(run);
  };
  window.addEventListener("message", onMessage);
  opener.postMessage(READY, origin);
  return () => window.removeEventListener("message", onMessage);
}

/** Holds the run in this browser while the person signs in, also when a confirmation email opens another tab. */
export function holdKeptRun(run: KeptRun) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(run));
  } catch {
    // Storage can be blocked or full. The open page still has the run.
  }
}

export function heldKeptRun(): KeptRun | null {
  try {
    const run = readKeptRun(JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "null"));
    if (!run) window.localStorage.removeItem(STORAGE_KEY);
    return run;
  } catch {
    return null;
  }
}

export function dropKeptRun() {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Nothing was stored.
  }
}
