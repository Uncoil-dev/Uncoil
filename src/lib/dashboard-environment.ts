/**
 * The environment picked in the dashboard top bar (production, staging, dev...), shared by Tracing,
 * Costs and Sessions. It is kept per project in localStorage, so it stays picked while moving between
 * pages, and announced with a window event so an open page follows a change at once.
 * An empty string means all environments.
 */
export const ENVIRONMENT_EVENT = "uncoil:environment";
const MAX_LENGTH = 200;

/** Words that mean "no filter" in old links and the earlier top bar control. */
const ALL_WORDS = new Set(["", "all", "all environments"]);

export function environmentStorageKey(projectId: string) {
  return `uncoil.environment.${projectId}`;
}

/** Trims a value from a URL or storage; any spelling of "all" becomes the empty string. */
export function normalizeEnvironment(value: string | null | undefined): string {
  const trimmed = (value ?? "").trim().slice(0, MAX_LENGTH);
  return ALL_WORDS.has(trimmed.toLowerCase()) ? "" : trimmed;
}

/** True in a browser; test runners may define a bare `window` without events or storage. */
const hasWindow = () => typeof window !== "undefined" && typeof window.addEventListener === "function" && typeof window.dispatchEvent === "function";

type Storage = Pick<globalThis.Storage, "getItem" | "setItem" | "removeItem">;

function storage(): Storage | null {
  try {
    return hasWindow() ? window.localStorage ?? null : null;
  } catch {
    // Storage can be blocked (private mode, strict cookie settings); the choice then lasts for the page only.
    return null;
  }
}

export function readEnvironment(projectId: string, store: Storage | null = storage()): string {
  try {
    return normalizeEnvironment(store?.getItem(environmentStorageKey(projectId)));
  } catch {
    return "";
  }
}

export function writeEnvironment(projectId: string, value: string, store: Storage | null = storage()) {
  const environment = normalizeEnvironment(value);
  try {
    if (environment) store?.setItem(environmentStorageKey(projectId), environment);
    else store?.removeItem(environmentStorageKey(projectId));
  } catch {
    // Ignored: see storage().
  }
  if (hasWindow()) {
    window.dispatchEvent(new CustomEvent(ENVIRONMENT_EVENT, { detail: { projectId, environment } }));
  }
  return environment;
}

/** Calls `listener` with the new environment whenever the top bar changes it for this project. */
export function onEnvironmentChange(projectId: string, listener: (environment: string) => void) {
  if (!hasWindow()) return () => {};
  const handle = (event: Event) => {
    const detail = (event as CustomEvent<{ projectId: string; environment: string }>).detail;
    if (detail?.projectId === projectId) listener(detail.environment);
  };
  window.addEventListener(ENVIRONMENT_EVENT, handle);
  return () => window.removeEventListener(ENVIRONMENT_EVENT, handle);
}

/**
 * The environment a page should open with: a value in its link wins (shared links stay exact),
 * otherwise the one picked earlier for this project.
 */
export function initialEnvironment(projectId: string, fromUrl: string | null | undefined, store: Storage | null = storage()) {
  return fromUrl != null ? normalizeEnvironment(fromUrl) : readEnvironment(projectId, store);
}

/** Names for the switch: the listed ones, plus the current pick when it is not among them (an old link, a quiet environment). */
export function environmentChoices(listed: readonly { value: string }[], current: string) {
  const names = listed.map((item) => item.value).filter(Boolean);
  return current && !names.includes(current) ? [current, ...names] : names;
}

/** "all" in a link means no environment filter, whatever was picked before, so it is not sent as one. */
export function withoutAllEnvironments<Q extends Record<string, string>>(query: Q): Q {
  if (query.environment === undefined || normalizeEnvironment(query.environment)) return query;
  const rest = { ...query };
  delete rest.environment;
  return rest;
}

/** The query as written to the address: "all" is kept while another environment is remembered, so a reload stays on all. */
export function addressQuery(projectId: string, query: Record<string, string>, store: Storage | null = storage()): Record<string, string> {
  return !query.environment && readEnvironment(projectId, store) ? { ...query, environment: "all" } : query;
}

/** Adds the remembered environment to a page's opening query when its link names none. */
export function withRememberedEnvironment<Q extends Record<string, string>>(projectId: string, query: Q, store: Storage | null = storage()): Q {
  if (query.environment !== undefined) return withoutAllEnvironments(query);
  const environment = readEnvironment(projectId, store);
  return environment ? { ...query, environment } : query;
}
