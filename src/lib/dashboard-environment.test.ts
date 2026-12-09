import { afterEach, describe, expect, it, vi } from "vitest";
import { environmentChoices, environmentStorageKey, initialEnvironment, withRememberedEnvironment, normalizeEnvironment, onEnvironmentChange, readEnvironment, writeEnvironment } from "./dashboard-environment";

function memoryStore() {
  const map = new Map<string, string>();
  return { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v), removeItem: (k: string) => void map.delete(k), map };
}

afterEach(() => vi.unstubAllGlobals());

describe("dashboard environment", () => {
  it("treats every spelling of all as no filter", () => {
    expect(normalizeEnvironment("all environments")).toBe("");
    expect(normalizeEnvironment(" All ")).toBe("");
    expect(normalizeEnvironment(null)).toBe("");
    expect(normalizeEnvironment(" staging ")).toBe("staging");
  });

  it("remembers the pick per project and forgets it when set back to all", () => {
    const store = memoryStore();
    writeEnvironment("p1", "production", store);
    expect(readEnvironment("p1", store)).toBe("production");
    expect(readEnvironment("p2", store)).toBe("");
    writeEnvironment("p1", "all", store);
    expect(store.map.has(environmentStorageKey("p1"))).toBe(false);
  });

  it("opens with the link's environment, else the remembered one", () => {
    const store = memoryStore();
    writeEnvironment("p1", "staging", store);
    expect(initialEnvironment("p1", null, store)).toBe("staging");
    expect(initialEnvironment("p1", "dev", store)).toBe("dev");
    expect(initialEnvironment("p1", "", store)).toBe("");
  });

  it("survives storage that throws", () => {
    const broken = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); }, removeItem: () => {} };
    expect(writeEnvironment("p1", "dev", broken)).toBe("dev");
    expect(readEnvironment("p1", broken)).toBe("");
  });

  it("tells open pages of the same project about a change", () => {
    vi.stubGlobal("window", new EventTarget());
    const seen: string[] = [];
    const stop = onEnvironmentChange("p1", (value) => seen.push(value));
    writeEnvironment("p2", "dev", memoryStore());
    writeEnvironment("p1", "staging", memoryStore());
    stop();
    writeEnvironment("p1", "dev", memoryStore());
    expect(seen).toEqual(["staging"]);
  });
});

describe("environment choices", () => {
  it("keeps the current pick visible when the project has no recent traces from it", () => {
    expect(environmentChoices([{ value: "production" }, { value: "staging" }], "dev")).toEqual(["dev", "production", "staging"]);
    expect(environmentChoices([{ value: "production" }], "production")).toEqual(["production"]);
    expect(environmentChoices([], "")).toEqual([]);
  });

  it("opens a page on the remembered environment unless its link names one", () => {
    const store = memoryStore();
    expect(withRememberedEnvironment("p1", { range: "7d" }, store)).toEqual({ range: "7d" });
    writeEnvironment("p1", "staging", store);
    expect(withRememberedEnvironment("p1", { range: "7d" }, store)).toEqual({ range: "7d", environment: "staging" });
    expect(withRememberedEnvironment("p1", { environment: "prod" }, store)).toEqual({ environment: "prod" });
  });
});

describe("menus that write the pick", () => {
  it("hand back the value to filter by, so choosing All clears the page filter and the memory together", () => {
    const store = memoryStore();
    expect(writeEnvironment("p1", "staging", store)).toBe("staging");
    expect(writeEnvironment("p1", "All environments", store)).toBe("");
    expect(withRememberedEnvironment("p1", {}, store)).toEqual({});
  });
});
