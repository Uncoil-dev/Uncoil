// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { EARLY_TRACES_MAX_AGE_MS, FRESH_WINDOW_MS, earlyTracesNow, earlyTracesScript, lastListEntry, readLastList, takeEarlyTraces, writeLastList, type EarlyTraces } from "./early-traces";

const ID = "proj_12345678";

function memoryStore(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key: string) => (data.has(key) ? data.get(key)! : null),
    setItem: (key: string, value: string) => { data.set(key, String(value)); },
    removeItem: (key: string) => { data.delete(key); },
  };
}

/** Runs the inline script against a stand-in window and returns what it left behind. */
function runScript(options: { path?: string; search?: string; storage?: Record<string, string>; session?: Record<string, string>; prerendering?: boolean; saveData?: boolean } = {}) {
  const source = earlyTracesScript(ID);
  if (!source) throw new Error("no script");
  const fetch = vi.fn((url: string, init?: RequestInit) => Promise.resolve(new Response(JSON.stringify({ url, init }))));
  const win: Record<string, unknown> = {
    location: { pathname: options.path ?? `/dashboard/${ID}/tracing`, search: options.search ?? "" },
    localStorage: memoryStore(options.storage),
    sessionStorage: memoryStore(options.session),
    navigator: { connection: { saveData: options.saveData ?? false } },
    fetch,
  };
  new Function("window", "document", source)(win, { prerendering: options.prerendering ?? false });
  return { slot: win.__uncoilEarlyTraces as EarlyTraces | undefined, fetch };
}

function slotFor(query: string, extra: Partial<EarlyTraces> = {}, body: Promise<Response> = Promise.resolve(new Response(JSON.stringify({ rows: [] })))): { __uncoilEarlyTraces?: EarlyTraces | null } {
  return { __uncoilEarlyTraces: { projectId: ID, url: `/api/projects/${ID}/traces?${query}`, query, now: 1000, startedAt: 1000, promise: body, ...extra } };
}

describe("earlyTracesScript", () => {
  it("refuses ids outside the plain id alphabet", () => {
    expect(earlyTracesScript("short")).toBeNull();
    expect(earlyTracesScript("abc</script><script>alert(1)</script>")).toBeNull();
    expect(earlyTracesScript("abcdefgh\"+alert(1)+\"")).toBeNull();
    expect(earlyTracesScript("a".repeat(65))).toBeNull();
  });

  it("is plain ASCII with no way to close the script element", () => {
    const source = earlyTracesScript(ID)!;
    expect(/^[\x20-\x7e]*$/.test(source)).toBe(true);
    expect(source.toLowerCase()).not.toContain("</");
    expect(source).toContain(JSON.stringify(ID));
  });

  it("leaves the request to the explorer when a range picked on another page will be added", () => {
    const session = { [`uncoil.timeRange.${ID}`]: JSON.stringify({ range: "7d" }) };
    expect(runScript({ session }).fetch).not.toHaveBeenCalled();
    expect(runScript({ session, search: "?range=90d" }).fetch).toHaveBeenCalledTimes(1);
  });

  it("starts the fresh profile request with no stored choices", () => {
    const { slot, fetch } = runScript();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(slot?.projectId).toBe(ID);
    const params = new URLSearchParams(slot!.query);
    expect([...params.keys()]).toEqual(["to", "from"]);
    expect(Number(params.get("to")) - Number(params.get("from"))).toBe(FRESH_WINDOW_MS);
    expect(slot!.query).toBe(`to=${slot!.now}&from=${slot!.now - FRESH_WINDOW_MS}`);
    expect(slot!.url).toBe(`/api/projects/${ID}/traces?${slot!.query}`);
    expect(fetch).toHaveBeenCalledWith(slot!.url, { credentials: "same-origin", cache: "no-store" });
  });

  it("allows an open trace and the default range in the address", () => {
    expect(runScript({ search: `?range=90d&trace=run_1` }).fetch).toHaveBeenCalledTimes(1);
  });

  it("does nothing for filters, other pages, prerendering or data saver", () => {
    for (const search of ["?status=error", "?range=7d", "?q=x", "?columns=%5B%5D", "?mode=map", "?range=90d&range=7d"]) {
      expect(runScript({ search }).fetch).not.toHaveBeenCalled();
    }
    expect(runScript({ path: `/dashboard/${ID}/costs` }).fetch).not.toHaveBeenCalled();
    expect(runScript({ path: `/dashboard/other_project_1/tracing` }).fetch).not.toHaveBeenCalled();
    expect(runScript({ prerendering: true }).fetch).not.toHaveBeenCalled();
    expect(runScript({ saveData: true }).fetch).not.toHaveBeenCalled();
  });

  it("skips the fresh request when stored choices would change it", () => {
    expect(runScript({ storage: { "uncoil.tracing.columns": "[]" } }).fetch).not.toHaveBeenCalled();
    expect(runScript({ storage: { [`uncoil.environment.${ID}`]: "production" } }).fetch).not.toHaveBeenCalled();
    expect(runScript({ storage: { "uncoil.tracing.errorGroups": "open" } }).fetch).not.toHaveBeenCalled();
  });

  it("rebuilds the last list request with the stored window", () => {
    const stored = JSON.stringify({ v: 1, range: "7d", params: "environment=production&errors=1&extras=tools", windowMs: 604_800_000 });
    const { slot } = runScript({ search: "?range=7d", storage: { [`uncoil.tracing.lastList:${ID}`]: stored, [`uncoil.environment.${ID}`]: "production" } });
    expect(slot!.query).toBe(`to=${slot!.now}&from=${slot!.now - 604_800_000}&environment=production&errors=1&extras=tools`);
  });

  it("skips a stored request it cannot rebuild", () => {
    const key = `uncoil.tracing.lastList:${ID}`;
    const filtered = JSON.stringify({ v: 1, range: "90d", params: "status=error", windowMs: FRESH_WINDOW_MS });
    expect(runScript({ storage: { [key]: filtered } }).fetch).not.toHaveBeenCalled();
    const otherRange = JSON.stringify({ v: 1, range: "7d", params: "", windowMs: 604_800_000 });
    expect(runScript({ storage: { [key]: otherRange } }).fetch).not.toHaveBeenCalled();
    const otherEnvironment = JSON.stringify({ v: 1, range: "90d", params: "environment=staging", windowMs: FRESH_WINDOW_MS });
    expect(runScript({ storage: { [key]: otherEnvironment } }).fetch).not.toHaveBeenCalled();
    expect(runScript({ storage: { [key]: "not json" } }).fetch).not.toHaveBeenCalled();
  });
});

describe("takeEarlyTraces", () => {
  it("hands over a matching request once and clears the slot", async () => {
    const win = slotFor("to=1000&from=0");
    expect(earlyTracesNow(win, ID, 2000)).toBe(1000);
    const taken = takeEarlyTraces(win, ID, "to=1000&from=0", 2000);
    await expect(taken).resolves.toEqual({ rows: [] });
    expect(win.__uncoilEarlyTraces).toBeNull();
    expect(takeEarlyTraces(win, ID, "to=1000&from=0", 2000)).toBeNull();
  });

  it("discards the slot for another project, other params or an old request", () => {
    for (const [win, project, query, now] of [
      [slotFor("to=1000&from=0"), "other_project_1", "to=1000&from=0", 2000],
      [slotFor("to=1000&from=0"), ID, "to=1000&from=0&status=error", 2000],
      [slotFor("to=1000&from=0"), ID, "to=1000&from=5", 2000],
      [slotFor("to=1000&from=0"), ID, "to=1000&from=0", 1000 + EARLY_TRACES_MAX_AGE_MS],
    ] as const) {
      expect(takeEarlyTraces(win, project, query, now)).toBeNull();
      expect(win.__uncoilEarlyTraces).toBeNull();
    }
    expect(earlyTracesNow(slotFor("q"), "other_project_1", 2000)).toBeNull();
    expect(earlyTracesNow(slotFor("q"), ID, 1000 + EARLY_TRACES_MAX_AGE_MS)).toBeNull();
    expect(takeEarlyTraces({}, ID, "to=1&from=0", 2000)).toBeNull();
  });

  it("rejects on a failed or refused request so the caller fetches again", async () => {
    const failed = slotFor("a=1", {}, Promise.reject(new TypeError("network")));
    await expect(takeEarlyTraces(failed, ID, "a=1", 2000)).rejects.toThrow();
    const refused = slotFor("a=1", {}, Promise.resolve(new Response(JSON.stringify({ error: "no" }), { status: 403 })));
    await expect(takeEarlyTraces(refused, ID, "a=1", 2000)).rejects.toThrow();
  });
});

describe("last list memory", () => {
  it("keeps the request without its window and reads it back", () => {
    const store = memoryStore();
    const params = new URLSearchParams("to=9000&from=1000&environment=production&extras=tools");
    writeLastList(store, ID, params, { range: "7d", environment: "production" });
    expect(readLastList(store, ID)).toEqual({ v: 1, range: "7d", params: "environment=production&extras=tools", windowMs: 8000 });
  });

  it("writes nothing for fixed windows or filters the page cannot rebuild", () => {
    expect(lastListEntry(new URLSearchParams("to=9&from=1"), { from: "1", to: "9" })).toBeNull();
    expect(lastListEntry(new URLSearchParams("to=9&from=1&status=error"), { range: "90d", status: "error" })).toBeNull();
    expect(lastListEntry(new URLSearchParams("to=9&from=1&errors=1&errorLimit=50"), { range: "90d" })).toBeNull();
    const store = memoryStore();
    writeLastList(store, ID, new URLSearchParams("to=9&from=1&status=error"), { range: "90d", status: "error" });
    expect(store.data.size).toBe(0);
  });

  it("survives blocked storage", () => {
    const blocked = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); }, removeItem: () => undefined };
    expect(() => writeLastList(blocked, ID, new URLSearchParams("to=9&from=1"), { range: "90d" })).not.toThrow();
    expect(readLastList(blocked, ID)).toBeNull();
  });
});
