const KEY = "uncoil.identity";

/** Tells this browser's other tabs who is signed in and which workspace is active. */
export function announceIdentity(identity: string) {
  try { window.localStorage.setItem(KEY, identity); } catch {}
}

/** Calls back when another tab announces a different account or workspace than this tab shows. */
export function onOtherIdentity(identity: string, changed: () => void) {
  const listener = (event: StorageEvent) => {
    if (event.key === KEY && event.newValue && event.newValue !== identity) changed();
  };
  window.addEventListener("storage", listener);
  return () => window.removeEventListener("storage", listener);
}
