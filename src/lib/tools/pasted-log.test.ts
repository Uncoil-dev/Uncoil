import { afterEach, expect, it, vi } from "vitest";
import { holdPastedLog, openWithPastedLog, takePastedLog } from "./pasted-log";

function storage() {
  const kept = new Map<string, string>();
  return { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k), size: () => kept.size };
}

afterEach(() => vi.unstubAllGlobals());

it("hands a pasted log over once and leaves nothing behind", () => {
  const sessionStorage = storage();
  vi.stubGlobal("window", { sessionStorage });
  holdPastedLog("ERROR tool refund failed");
  expect(takePastedLog()).toBe("ERROR tool refund failed");
  expect(sessionStorage.size()).toBe(0);
  expect(takePastedLog()).toBe("");
});

it("forgets an older log when the box is sent empty", () => {
  vi.stubGlobal("window", { sessionStorage: storage() });
  holdPastedLog("an older log");
  holdPastedLog("  ");
  expect(takePastedLog()).toBe("");
});

it("opens the checker empty when the browser blocks storage", () => {
  vi.stubGlobal("window", { get sessionStorage() { throw new Error("blocked"); } });
  expect(() => holdPastedLog("a log")).not.toThrow();
  expect(takePastedLog()).toBe("");
});

it("opens the checker with a full page load, after the log is stored", () => {
  const sessionStorage = storage();
  const opened: [string, number][] = [];
  vi.stubGlobal("window", { sessionStorage, location: { assign: (to: string) => opened.push([to, sessionStorage.size()]) } });
  openWithPastedLog("ERROR tool refund failed", "/tools/agent-log-checker#tool");
  expect(opened).toEqual([["/tools/agent-log-checker#tool", 1]]);
  expect(takePastedLog()).toBe("ERROR tool refund failed");
});
