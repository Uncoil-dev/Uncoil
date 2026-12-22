/**
 * Starts the Tracing page's first list request while the HTML is still parsing, before the client-side project
 * gate has finished. The request is authorized by the server route from the session cookie like any other; its
 * answer is only handed to the explorer, which mounts behind the gate, and only when the explorer is about to
 * send exactly the same request. Anything else (another project, other filters, an old or used request) is
 * dropped and the explorer fetches as usual. Nothing here stores response bodies.
 */

/** An early request older than this is not used; the explorer fetches again. */
export const EARLY_TRACES_MAX_AGE_MS = 15_000;
/** The window of the default range (90 days) a fresh profile opens with. */
export const FRESH_WINDOW_MS = 7_776_000_000;
const LAST_LIST_PREFIX = "uncoil.tracing.lastList:";
const PROJECT_ID = /^[A-Za-z0-9_-]{8,64}$/;
/** Request keys that come from this browser's stored choices (environment, error groups panel, columns), never from the address. */
const REBUILDABLE_KEYS = ["environment", "errors", "extras", "meta"];
/** Page keys a remembered list may have been loaded with; any other key is a filter or mode from the address. */
const LAST_LIST_INPUT_KEYS = ["range", "environment"];

export type EarlyTraces = { projectId: string; url: string; query: string; now: number; startedAt: number; promise: Promise<Response> };
type EarlyWindow = { __uncoilEarlyTraces?: EarlyTraces | null };
type LastList = { v: 1; range: string; params: string; windowMs: number };
type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/**
 * Source of the inline script, or null for an id that is not a plain project id. The script runs only on
 * /dashboard/<id>/tracing with an address that holds nothing but range and trace, and only when it can rebuild
 * the explorer's first request: the remembered last list (same range, same environment, no filters) or, on a
 * profile with no stored choices, the default 90-day request. It skips prerendering and data saver.
 */
export function earlyTracesScript(projectId: string): string | null {
  if (!PROJECT_ID.test(projectId)) return null;
  const id = JSON.stringify(projectId);
  return [
    "(function(){try{",
    `var p=${id},w=window,d=document,n=w.navigator,l=w.location;`,
    "if(d.prerendering||(n&&n.connection&&n.connection.saveData))return;",
    "var base=\"/dashboard/\"+p+\"/tracing\";if(l.pathname!==base&&l.pathname!==base+\"/\")return;",
    "var range=\"90d\",bad=false,seen={};",
    "new URLSearchParams(l.search).forEach(function(v,k){if(!v)return;if(seen[k]||(k!==\"range\"&&k!==\"trace\"))bad=true;seen[k]=1;if(k===\"range\")range=v;});",
    "if(bad)return;",
    // A range picked on another page is added by the explorer, so the request cannot be guessed here.
    "if(!seen.range&&!seen.trace&&w.sessionStorage&&w.sessionStorage.getItem(\"uncoil.timeRange.\"+p))return;",
    "var s=w.localStorage,e=(s.getItem(\"uncoil.environment.\"+p)||\"\").trim().slice(0,200);",
    "if(/^(all|all environments)$/i.test(e))e=\"\";",
    `var raw=s.getItem(${JSON.stringify(LAST_LIST_PREFIX)}+p),rest="",span=${FRESH_WINDOW_MS};`,
    "if(raw){var o=JSON.parse(raw);",
    "if(!o||o.v!==1||o.range!==range||typeof o.params!==\"string\"||typeof o.windowMs!==\"number\"||!(o.windowMs>0))return;",
    `var keys=${JSON.stringify(REBUILDABLE_KEYS)},ok=true,env="";`,
    "new URLSearchParams(o.params).forEach(function(v,k){if(k===\"environment\")env=v;else if(keys.indexOf(k)<0)ok=false;});",
    "if(!ok||env!==e)return;rest=o.params;span=o.windowMs;",
    "}else{var g=s.getItem(\"uncoil.tracing.errorGroups\");",
    "if(range!==\"90d\"||e||s.getItem(\"uncoil.tracing.columns\")!==null||(g!==null&&g!==\"closed\"))return;}",
    "var t=Date.now(),q=\"to=\"+t+\"&from=\"+(t-span)+(rest?\"&\"+rest:\"\"),u=\"/api/projects/\"+encodeURIComponent(p)+\"/traces?\"+q;",
    "var r=w.fetch(u,{credentials:\"same-origin\",cache:\"no-store\"});r.catch(function(){});",
    "w.__uncoilEarlyTraces={projectId:p,url:u,query:q,now:t,startedAt:t,promise:r};",
    "}catch(x){}})();",
  ].join("");
}

function freshSlot(win: object, projectId: string, now: number) {
  const slot = (win as EarlyWindow).__uncoilEarlyTraces;
  return slot && slot.projectId === projectId && now - slot.startedAt < EARLY_TRACES_MAX_AGE_MS ? slot : null;
}

/** The time the early request used for its window, so the explorer's first request can use the same one. */
export function earlyTracesNow(win: object, projectId: string, now = Date.now()): number | null {
  return freshSlot(win, projectId, now)?.now ?? null;
}

/**
 * Takes the early request once. Returns its JSON body when it was for this project, is recent and its query
 * (window included) is byte-identical to `query`; otherwise null. The slot is cleared either way. The returned
 * promise rejects on a network error or a non-OK status, and the caller then fetches normally.
 */
export function takeEarlyTraces(win: object, projectId: string, query: string, now = Date.now()): Promise<unknown> | null {
  const slot = freshSlot(win, projectId, now);
  if ((win as EarlyWindow).__uncoilEarlyTraces) (win as EarlyWindow).__uncoilEarlyTraces = null;
  if (!slot || slot.query !== query) return null;
  return slot.promise.then((response) => {
    if (!response.ok) throw new Error(`Early traces request failed with status ${response.status}`);
    return response.json() as Promise<unknown>;
  });
}

/** What to remember of a loaded list, or null when the inline script could not rebuild it (fixed window, filters, mode). */
export function lastListEntry(listParams: URLSearchParams, listInput: Record<string, string>): LastList | null {
  if (!listInput.range || Object.keys(listInput).some((key) => !LAST_LIST_INPUT_KEYS.includes(key))) return null;
  const windowMs = Number(listParams.get("to")) - Number(listParams.get("from"));
  if (!Number.isFinite(windowMs) || windowMs <= 0) return null;
  const rest = new URLSearchParams(listParams);
  rest.delete("to");
  rest.delete("from");
  if ([...rest.keys()].some((key) => !REBUILDABLE_KEYS.includes(key))) return null;
  return { v: 1, range: listInput.range, params: rest.toString(), windowMs };
}

/** Remembers the request of a loaded list (without its window) for the next page load of this project. */
export function writeLastList(store: Store, projectId: string, listParams: URLSearchParams, listInput: Record<string, string>) {
  const entry = lastListEntry(listParams, listInput);
  if (!entry) return;
  try { store.setItem(LAST_LIST_PREFIX + projectId, JSON.stringify(entry)); } catch {}
}

export function readLastList(store: Store, projectId: string): LastList | null {
  try {
    const parsed = JSON.parse(store.getItem(LAST_LIST_PREFIX + projectId) ?? "null") as Partial<LastList> | null;
    if (parsed?.v !== 1 || typeof parsed.range !== "string" || typeof parsed.params !== "string" || typeof parsed.windowMs !== "number") return null;
    return { v: 1, range: parsed.range, params: parsed.params, windowMs: parsed.windowMs };
  } catch {
    return null;
  }
}
