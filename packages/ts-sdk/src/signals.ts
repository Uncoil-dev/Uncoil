type Ticket = { spanId: string; root: boolean; promise: Promise<boolean>; settle: (accepted: boolean) => void };
type Run = { pending: Set<Ticket>; accepted: boolean };
type Scope = { credential: symbol; route: string };
// Intern credentials only while work is active. Other keys contain opaque identities.
const identities = new Map<string, { id: symbol; refs: number }>();
const runs = new Map<symbol, Map<string, Run>>();
const scores = new Map<symbol, Map<string, Promise<void>>>();
const credentials = new Map<symbol, string>();

function release(key: Scope) {
  const credential = credentials.get(key.credential);
  if (credential === undefined) return;
  const entry = identities.get(credential);
  if (entry && --entry.refs === 0) {
    identities.delete(credential);
    credentials.delete(key.credential);
  }
}

export function scope(host: string, project: string | undefined, credential: string, run: string): Scope {
  const entry = identities.get(credential) ?? { id: Symbol(), refs: 0 };
  entry.refs++;
  identities.set(credential, entry);
  credentials.set(entry.id, credential);
  return { credential: entry.id, route: JSON.stringify([host, project, run]) };
}

export function register(key: Scope, spanId: string, root: boolean) {
  let settle!: (accepted: boolean) => void;
  const promise = new Promise<boolean>((resolve) => { settle = resolve; });
  const ticket = { spanId, root, promise, settle };
  const routes = runs.get(key.credential) ?? new Map<string, Run>();
  runs.set(key.credential, routes);
  const run = routes.get(key.route) ?? { pending: new Set<Ticket>(), accepted: false };
  routes.set(key.route, run);
  run.pending.add(ticket);
  return (accepted: boolean) => {
    if (!run.pending.delete(ticket)) return;
    run.accepted ||= accepted;
    if (!run.pending.size) {
      routes.delete(key.route);
      if (!routes.size) runs.delete(key.credential);
    }
    settle(accepted);
    release(key);
  };
}

export function dependencies(key: Scope, spanId?: string): Promise<boolean>[] {
  const run = runs.get(key.credential)?.get(key.route);
  if (!run) return [];
  const pending = [...run.pending];
  if (spanId) return pending.filter((t) => t.spanId === spanId).map((t) => t.promise);
  const roots = pending.filter((t) => t.root);
  if (roots.length) return roots.map((t) => t.promise);
  return run.accepted ? [] : pending.map((t) => t.promise);
}

export function signal(scope: Scope, name: string | undefined, deps: Promise<boolean>[], send: (accepted: boolean) => Promise<void>) {
  const key = name === undefined ? undefined : JSON.stringify([scope.route, name]);
  const routes = scores.get(scope.credential) ?? new Map<string, Promise<void>>();
  const previous = key ? routes.get(key) : undefined;
  const work = (async () => {
    if (previous) await previous.catch(() => {});
    const results = deps.length ? await Promise.all(deps) : [];
    await send(!results.length || results.some(Boolean));
  })();
  if (key) {
    scores.set(scope.credential, routes);
    routes.set(key, work);
  }
  const cleanup = () => {
    release(scope);
    if (key && routes.get(key) === work) {
      routes.delete(key);
      if (!routes.size) scores.delete(scope.credential);
    }
  };
  void work.then(cleanup, cleanup);
  return work;
}
