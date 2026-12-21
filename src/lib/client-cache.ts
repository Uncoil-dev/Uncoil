/**
 * One in-memory JSON cache for dashboard reads in the browser.
 *
 * - Identical requests that are in flight at the same time share one network call.
 * - A read younger than `maxAgeMs` is answered from memory; older entries stay readable through `peek`
 *   so a page can paint the last result at once while it asks again (stale while revalidate).
 * - A caller that gives up (its AbortSignal fires) leaves the shared request; the request itself is
 *   aborted only when no caller is left waiting for it.
 * - Every entry belongs to a scope (the signed-in user and organization). Switching scope drops the
 *   other scopes' entries and aborts their requests, so one account never reads another's data.
 * - A 401 or 403 drops the cached reads of that project, so lost access is not hidden by old data.
 * - Size is bounded by entry count and by an estimate of the JSON size; the least recently used go first.
 */

export class CachedFetchError extends Error {
  constructor(readonly status: number, readonly body: unknown) {
    super(`Request failed with status ${status}`);
    this.name = "CachedFetchError";
  }
}

export type LoadOptions = {
  /** How old a kept answer may be and still be returned without a request. 0 only shares in-flight requests. */
  maxAgeMs?: number;
  signal?: AbortSignal;
  /** A body that fails this check is treated as an error and never kept. */
  validate?: (body: unknown) => boolean;
  /** false shares the request but does not keep its answer, for URLs that are never asked twice. */
  keep?: boolean;
};

type Entry = { value: unknown; at: number; bytes: number };
type Flight = { promise: Promise<unknown>; controller: AbortController; waiters: number; done: boolean };

const PROJECT_URL = /^\/api\/projects\/([^/?]+)/;

function abortError() {
  return new DOMException("The request was aborted.", "AbortError");
}

export function isAbortError(reason: unknown) {
  return reason instanceof DOMException ? reason.name === "AbortError" : (reason as { name?: string } | null)?.name === "AbortError";
}

export class JsonCache {
  private entries = new Map<string, Entry>();
  private flights = new Map<string, Flight>();
  private listeners = new Set<() => void>();
  private bytes = 0;
  private scope: string | null = null;
  private readonly maxEntries: number;
  private readonly maxBytes: number;
  private readonly fetcher: typeof fetch;
  private readonly now: () => number;

  constructor(options: { maxEntries?: number; maxBytes?: number; fetcher?: typeof fetch; now?: () => number } = {}) {
    this.maxEntries = options.maxEntries ?? 200;
    this.maxBytes = options.maxBytes ?? 8 * 1024 * 1024;
    this.fetcher = options.fetcher ?? ((...args) => fetch(...args));
    this.now = options.now ?? Date.now;
  }

  private key(scope: string | null, url: string) {
    return `${scope ?? "signed-out"}\n${url}`;
  }

  /** The kept answer for `url`, however old, with its age. Marks it recently used. */
  peek<T>(scope: string | null, url: string): { value: T; ageMs: number } | undefined {
    const key = this.key(scope, url);
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    this.entries.delete(key);
    this.entries.set(key, entry);
    return { value: entry.value as T, ageMs: this.now() - entry.at };
  }

  /** Keeps a value under any key, for answers a page assembles itself (such as its last list view). */
  put(scope: string | null, url: string, value: unknown) {
    if (scope !== this.scope) return;
    const key = this.key(scope, url);
    let bytes = 0;
    try { bytes = JSON.stringify(value)?.length ?? 0; } catch { return; }
    // One answer bigger than a quarter of the budget would push out everything else.
    if (bytes > this.maxBytes / 4) return;
    this.remove(key);
    this.entries.set(key, { value, at: this.now(), bytes });
    this.bytes += bytes;
    while (this.entries.size > this.maxEntries || this.bytes > this.maxBytes) this.remove(this.entries.keys().next().value!);
    this.emit();
  }

  /** Reads `url` as JSON, from memory when fresh enough, sharing any identical request already running. */
  load<T>(scope: string | null, url: string, options: LoadOptions = {}): Promise<T> {
    const { maxAgeMs = 0, signal, validate, keep = true } = options;
    if (signal?.aborted) return Promise.reject(abortError());
    const key = this.key(scope, url);
    const kept = this.entries.get(key);
    if (kept && maxAgeMs > 0 && this.now() - kept.at < maxAgeMs) return Promise.resolve(this.peek<T>(scope, url)!.value);
    let flight = this.flights.get(key);
    if (!flight) flight = this.start(scope, url, key, validate, keep);
    return this.join<T>(key, flight, signal);
  }

  private start(scope: string | null, url: string, key: string, validate: ((body: unknown) => boolean) | undefined, keep: boolean): Flight {
    const controller = new AbortController();
    const flight: Flight = { controller, waiters: 0, done: false, promise: Promise.resolve() };
    flight.promise = (async () => {
      const response = await this.fetcher(url, { cache: "no-store", credentials: "same-origin", signal: controller.signal });
      const body: unknown = await response.json().catch(() => ({}));
      if (response.status === 401 || response.status === 403) this.dropProject(url);
      if (!response.ok || (validate && !validate(body))) throw new CachedFetchError(response.status, body);
      // An answer that arrives after a sign-out or account switch belongs to nobody on this page now.
      if (keep && scope === this.scope && this.flights.get(key) === flight) this.put(scope, url, body);
      return body;
    })().finally(() => {
      flight.done = true;
      if (this.flights.get(key) === flight) this.flights.delete(key);
    });
    // Callers each attach their own handlers; this keeps an unwatched failure from being reported as unhandled.
    flight.promise.catch(() => undefined);
    this.flights.set(key, flight);
    return flight;
  }

  private join<T>(key: string, flight: Flight, signal?: AbortSignal): Promise<T> {
    flight.waiters += 1;
    return new Promise<T>((resolve, reject) => {
      let left = false;
      const leave = () => {
        if (left) return;
        left = true;
        flight.waiters -= 1;
        signal?.removeEventListener("abort", onAbort);
      };
      const onAbort = () => {
        leave();
        reject(abortError());
        if (flight.waiters > 0 || flight.done) return;
        // An effect that re-runs with identical inputs leaves and asks again in the same turn; waiting one
        // microtask lets that read take this request over instead of starting a second one.
        queueMicrotask(() => {
          if (flight.waiters > 0 || flight.done) return;
          flight.controller.abort();
          if (this.flights.get(key) === flight) this.flights.delete(key);
        });
      };
      signal?.addEventListener("abort", onAbort, { once: true });
      flight.promise.then(
        (value) => { if (!left) { leave(); resolve(value as T); } },
        (reason: unknown) => { if (!left) { leave(); reject(reason); } },
      );
    });
  }

  /** Makes `scope` the only one kept: other scopes' entries are dropped and their requests aborted. */
  setScope(scope: string | null) {
    if (scope === this.scope) return;
    this.scope = scope;
    const mine = `${scope ?? "signed-out"}\n`;
    for (const key of [...this.entries.keys()]) if (!key.startsWith(mine)) this.remove(key);
    for (const [key, flight] of [...this.flights]) {
      if (key.startsWith(mine)) continue;
      flight.controller.abort();
      this.flights.delete(key);
    }
    this.emit();
  }

  /** Drops kept answers whose URL matches; requests already running finish for their callers but are not kept. */
  invalidate(match: (url: string) => boolean) {
    let changed = false;
    for (const key of [...this.entries.keys()]) {
      if (match(key.slice(key.indexOf("\n") + 1))) { this.remove(key); changed = true; }
    }
    // A request already running may carry the state from before this change: it still answers its
    // callers, but is not kept and no later read joins it.
    for (const key of [...this.flights.keys()]) {
      if (!match(key.slice(key.indexOf("\n") + 1))) continue;
      this.flights.delete(key);
    }
    if (changed) this.emit();
  }

  /** Drops every kept read for one project, in every scope. */
  invalidateProject(projectId: string) {
    const prefix = `/api/projects/${encodeURIComponent(projectId)}/`;
    const view = `view:${projectId}:`;
    this.invalidate((url) => url.startsWith(prefix) || url.startsWith(view));
  }

  private dropProject(url: string) {
    const match = PROJECT_URL.exec(url);
    if (match) this.invalidateProject(decodeURIComponent(match[1]));
  }

  clear() {
    for (const flight of this.flights.values()) flight.controller.abort();
    this.flights.clear();
    this.entries.clear();
    this.bytes = 0;
    this.emit();
  }

  /** Called after any change; returns an unsubscribe function. */
  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  stats() {
    return { entries: this.entries.size, bytes: this.bytes, inFlight: this.flights.size, scope: this.scope };
  }

  private remove(key: string) {
    const entry = this.entries.get(key);
    if (!entry) return;
    this.entries.delete(key);
    this.bytes -= entry.bytes;
  }

  private emit() {
    for (const listener of this.listeners) listener();
  }
}

/** The dashboard's shared cache. Its scope follows the signed-in identity (see AuthIdentityProvider). */
export const dashboardCache = new JsonCache();
