/**
 * localStorage access that never throws. Browsers block or throw on storage in private windows, with site data
 * disabled, or when the quota is full; a preference lookup must not break navigation.
 */
export function readLocalStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeLocalStorage(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Persisting a preference is best effort.
  }
}

export function removeLocalStorage(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Best effort.
  }
}
