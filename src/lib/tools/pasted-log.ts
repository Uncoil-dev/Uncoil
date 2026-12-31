// A log pasted on another page of the site, on its way to the log checker. It waits in this tab's
// session storage, is never sent, and is removed the moment the checker opens it.
const KEY = "uncoil.pasted-log";

/** Holds a log for the checker to open with. */
export function holdPastedLog(text: string) {
  try {
    if (text.trim()) window.sessionStorage.setItem(KEY, text);
    else window.sessionStorage.removeItem(KEY);
  } catch {
    // Storage is blocked or full: the checker opens empty and the log can be pasted there.
  }
}

/**
 * Opens the checker at `address` with a log. Always a full page load: the guard on the Google tags makes one on the
 * way to a tool page anyway, and by then a checker opened by the router has already taken the log.
 */
export function openWithPastedLog(text: string, address: string) {
  holdPastedLog(text);
  window.location.assign(address);
}

/** Hands over the waiting log, once. Empty when there is none. */
export function takePastedLog() {
  try {
    const text = window.sessionStorage.getItem(KEY) ?? "";
    window.sessionStorage.removeItem(KEY);
    return text;
  } catch {
    return "";
  }
}
