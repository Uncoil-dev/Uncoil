import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { LIST_MARK, closeTraceHistory, listMark, queryFromSearch, saveListScroll, syncTraceUrl, takeListScroll, traceUrl } from "./trace-history";
import { returnFocusToRow } from "./focus-return";
import { SkipToTraces, focusFirstTrace, focusTraceRows } from "./skip-to-traces";

const list = { range: "7d", status: "error", q: "timeout", sort: "cost", dir: "asc", savedView: "v1", page: "2" };

/** A tiny stand-in for window: one history entry that pushState and replaceState update, so no browser is needed. */
function fakeWindow(path = "/dashboard/p1/tracing", search = "?range=7d") {
  const win = {
    location: { pathname: path, search },
    history: {
      state: null as unknown,
      pushState: vi.fn((state: unknown, _title: string, url: string) => apply(state, url)),
      replaceState: vi.fn((state: unknown, _title: string, url: string) => apply(state, url)),
      back: vi.fn(),
    },
  };
  function apply(state: unknown, url: string) {
    win.history.state = state;
    const [pathname, query = ""] = url.split("?");
    win.location.pathname = pathname;
    win.location.search = query ? `?${query}` : "";
  }
  return win;
}

describe("trace history", () => {
  it("pushes exactly one entry when a trace is opened from the list, with the list filters in the URL", () => {
    const win = fakeWindow();
    expect(syncTraceUrl(win, { ...list, trace: "r1" }, list, true)).toBe("push");
    expect(win.history.pushState).toHaveBeenCalledTimes(1);
    expect(win.history.replaceState).not.toHaveBeenCalled();
    const params = new URLSearchParams(win.location.search);
    for (const [key, value] of Object.entries({ ...list, trace: "r1" })) expect(params.get(key)).toBe(value);
    expect((win.history.state as Record<string, string>)[LIST_MARK]).toBe(listMark(list));
  });

  it("restores filters from a list URL on popstate, with no trace open", () => {
    const query = queryFromSearch("?range=7d&status=error&q=timeout&sort=cost&dir=asc&savedView=v1&page=2");
    expect(query).toEqual(list);
    expect(query.trace).toBeUndefined();
  });

  it("reads a trace URL on popstate so the panel opens", () => {
    expect(queryFromSearch("?range=7d&status=error&trace=r1").trace).toBe("r1");
  });

  it("does not push for a direct deep link, and rewrites the /tracing/<id> form in place", () => {
    const win = fakeWindow("/dashboard/p1/tracing/r1", "");
    expect(syncTraceUrl(win, { range: "90d", trace: "r1" }, null, false)).toBe("replace");
    expect(syncTraceUrl(win, { range: "90d", trace: "r1" }, null, true)).toBe("replace");
    expect(win.history.pushState).not.toHaveBeenCalled();
    expect(win.location.pathname).toBe("/dashboard/p1/tracing");
    expect(win.location.search).toBe("?range=90d&trace=r1");
    expect(traceUrl("/x/tracing/abc/", {})).toBe("/x/tracing");
  });

  it("goes back when the open created the entry, and replaces for a deep link", () => {
    const back = vi.fn();
    expect(closeTraceHistory({ history: { state: { [LIST_MARK]: "{}" }, back } as unknown as History })).toBe("back");
    expect(back).toHaveBeenCalledTimes(1);
    expect(closeTraceHistory({ history: { state: null, back } as unknown as History })).toBe("replace");
    expect(back).toHaveBeenCalledTimes(1);
  });

  it("only replaces while typing, changing filters, moving between traces or refreshing", () => {
    const win = fakeWindow();
    syncTraceUrl(win, { ...list, q: "t" }, list, false);
    syncTraceUrl(win, { ...list, q: "ti" }, { ...list, q: "t" }, false);
    syncTraceUrl(win, { ...list, trace: "r2" }, { ...list, trace: "r1" }, true);
    expect(win.history.pushState).not.toHaveBeenCalled();
  });

  it("keeps the list marker while the same filters stay, and drops it when they change", () => {
    const win = fakeWindow();
    syncTraceUrl(win, { ...list, trace: "r1" }, list, true);
    syncTraceUrl(win, { ...list, trace: "r2" }, { ...list, trace: "r1" }, true);
    expect((win.history.state as Record<string, string>)[LIST_MARK]).toBe(listMark(list));
    syncTraceUrl(win, { ...list, q: "other", trace: "r2" }, { ...list, trace: "r2" }, false);
    expect(win.history.state).toBeNull();
  });

  it("remembers the list scroll position once, and not for long", () => {
    const store = new Map<string, string>();
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) };
    saveListScroll(storage, "/t?range=7d", 480, 1000);
    expect(takeListScroll(storage, "/t?range=7d", 2000)).toBe(480);
    expect(takeListScroll(storage, "/t?range=7d", 2000)).toBeNull();
    saveListScroll(storage, "/t", 10, 0);
    expect(takeListScroll(storage, "/t", 3 * 60 * 60_000)).toBeNull();
  });
});

type FakeEl = { id?: string; dataset?: { runId: string }; focus: () => void; scrollIntoView?: () => void };

/** A document with a few elements and an activeElement that follows focus(), enough for the two focus helpers. */
function fakeDoc(elements: FakeEl[]) {
  const body = { name: "body" };
  const doc = { body, activeElement: body as unknown, getElementById: (id: string) => elements.find((el) => el.id === id) ?? null, querySelectorAll: (selector: string) => selector === "tr[data-run-id]" ? elements.filter((el) => el.dataset) : [] };
  for (const el of elements) { const original = el.focus; el.focus = () => { doc.activeElement = el; original(); }; }
  return doc as unknown as Document & { activeElement: unknown };
}

describe("keyboard access", () => {
  it("renders the skip link with the label and target", () => {
    const html = renderToStaticMarkup(createElement(SkipToTraces));
    expect(html).toContain('href="#trace-rows"');
    expect(html).toContain("Skip to traces");
    expect(html).toContain("sr-only");
    expect(html).toContain("focus:h-10");
  });

  it("moves focus to the trace list container", () => {
    const box: FakeEl = { id: "trace-rows", focus: vi.fn(), scrollIntoView: vi.fn() };
    const doc = fakeDoc([box]);
    expect(focusTraceRows(doc)).toBe(true);
    expect(box.scrollIntoView).toHaveBeenCalled();
    expect(doc.activeElement).toBe(box);
    expect(focusTraceRows(fakeDoc([]))).toBe(false);
  });

  it("puts focus on the first trace row for the skip link, or on the list when there are no rows", () => {
    const rowFocus = vi.fn();
    const row = { dataset: { runId: "r1" }, focus: rowFocus, scrollIntoView: vi.fn() };
    const withRow = { querySelector: (selector: string) => (selector === "tr[data-run-id]" ? row : null), getElementById: () => null } as unknown as Document;
    expect(focusFirstTrace(withRow)).toBe(true);
    expect(rowFocus).toHaveBeenCalledTimes(1);
    const boxFocus = vi.fn();
    const box = { id: "trace-rows", focus: boxFocus, scrollIntoView: vi.fn() };
    const noRows = { querySelector: () => null, getElementById: (id: string) => (id === "trace-rows" ? box : null) } as unknown as Document;
    expect(focusFirstTrace(noRows)).toBe(true);
    expect(boxFocus).toHaveBeenCalledTimes(1);
  });

  it("returns focus to the row that was open, unless focus moved elsewhere", () => {
    const r1: FakeEl = { dataset: { runId: "r1" }, focus: vi.fn() };
    const r2: FakeEl = { dataset: { runId: "r2" }, focus: vi.fn() };
    const other: FakeEl = { id: "other", focus: vi.fn() };
    const doc = fakeDoc([r1, r2, other]);
    expect(returnFocusToRow(doc, "r2")).toBe(true);
    expect(doc.activeElement).toBe(r2);
    other.focus();
    expect(returnFocusToRow(doc, "r1")).toBe(false);
    expect(doc.activeElement).toBe(other);
    expect(returnFocusToRow(doc, "missing")).toBe(false);
  });
});
