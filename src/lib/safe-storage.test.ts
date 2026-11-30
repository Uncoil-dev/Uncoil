import assert from "node:assert/strict";
import test from "node:test";
import { readLocalStorage, removeLocalStorage, writeLocalStorage } from "./safe-storage.ts";

function installStorage(throwing: boolean) {
  const store = new Map<string, string>();
  const guard = () => { if (throwing) throw new Error("SecurityError"); };
  Object.defineProperty(globalThis, "window", { configurable: true, value: { localStorage: {
    getItem: (k: string) => { guard(); return store.get(k) ?? null; },
    setItem: (k: string, v: string) => { guard(); store.set(k, v); },
    removeItem: (k: string) => { guard(); store.delete(k); },
  } } });
}

test("reads, writes and removes values when storage works", () => {
  installStorage(false);
  writeLocalStorage("uncoil.lastProjectId", "p1");
  assert.equal(readLocalStorage("uncoil.lastProjectId"), "p1");
  removeLocalStorage("uncoil.lastProjectId");
  assert.equal(readLocalStorage("uncoil.lastProjectId"), null);
});

test("returns null and does not throw when storage is blocked", () => {
  installStorage(true);
  assert.equal(readLocalStorage("uncoil.lastProjectId"), null);
  assert.doesNotThrow(() => writeLocalStorage("uncoil.lastProjectId", "p1"));
  assert.doesNotThrow(() => removeLocalStorage("uncoil.lastProjectId"));
});
