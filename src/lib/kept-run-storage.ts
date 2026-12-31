/** Where the browser holds a kept run until it is saved. Apart from the rest, because every page that can sign out loads this. */
export const KEPT_RUN_KEY = "uncoil.keptRun";

export function dropKeptRun() {
  try {
    window.localStorage.removeItem(KEPT_RUN_KEY);
  } catch {
    // Storage is blocked, so nothing was stored.
  }
}

/** Runs a sign-out that is part of signing up, such as starting over with another email. The waiting run stays. */
export async function withKeptRun(signOut: () => Promise<unknown>) {
  let held: string | null = null;
  try {
    held = window.localStorage.getItem(KEPT_RUN_KEY);
  } catch {
    // Storage is blocked, so nothing was stored.
  }
  await signOut();
  if (held !== null) window.localStorage.setItem(KEPT_RUN_KEY, held);
}
