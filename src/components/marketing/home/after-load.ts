/** The longest a stuck picture or script on the page may hold back what waits for the page to load. */
export const LOAD_WAIT_MS = 5000;

/** Calls `run` once, when the page has loaded or after LOAD_WAIT_MS, whichever comes first. Returns a cancel. */
export function afterLoad(run: () => void): () => void {
  if (document.readyState === "complete") {
    run();
    return () => {};
  }
  const cancel = () => {
    window.removeEventListener("load", go);
    clearTimeout(timer);
  };
  const go = () => {
    cancel();
    run();
  };
  const timer = setTimeout(go, LOAD_WAIT_MS);
  window.addEventListener("load", go);
  return cancel;
}
