import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadChats, saveChats } from "@/components/dashboard/assistant/assistant-panel";
import { readSaved } from "@/components/dashboard/alerts/alerts-workspace";
import { accountKey, dropUnownedLists } from "./account-storage";
import {
  claimFirstTrace,
  claimSetupFor,
  clearOneTimeApiKey,
  clearReturnPath,
  dismissOnboarding,
  getOneTimeApiKey,
  getReturnPath,
  hasDismissedOnboarding,
  hasOneTimeApiKey,
  oneTimeKeyMatches,
  secondsSinceSignup,
  setOneTimeApiKey,
  setReturnPath,
  subscribeToOneTimeApiKey,
} from "./onboarding-client-state";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadUncoilEnv } from "../../packages/ts-sdk/src/login";

vi.mock("@/lib/auth-client", () => ({ authClient: {} }));

function createStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
    clear: () => data.clear(),
  };
}

const fakeKey = ["fake", "one", "time", "value"].join("-");

describe("onboarding client state", () => {
  let session: ReturnType<typeof createStorage>;
  let local: ReturnType<typeof createStorage>;

  beforeEach(() => {
    session = createStorage();
    local = createStorage();
    vi.stubGlobal("window", { sessionStorage: session, localStorage: local });
    clearOneTimeApiKey();
  });

  afterEach(() => {
    clearOneTimeApiKey();
    vi.unstubAllGlobals();
  });

  it("lets one setup page in this browser count a project's first run, and still counts where storage is blocked", () => {
    expect(claimFirstTrace("p1")).toBe(true);
    expect(claimFirstTrace("p1")).toBe(false);
    expect(claimFirstTrace("p2")).toBe(true);
    vi.stubGlobal("window", { sessionStorage: session, get localStorage() { throw new Error("blocked"); } });
    expect(claimFirstTrace("p2")).toBe(true);
  });

  describe("two accounts in one browser", () => {
    const chat = { id: "c1", title: "Refund", updatedAt: 1, messages: [{ kind: "user" as const, text: "Refund" }] };
    const view = { name: "Mine", status: "all", tag: null, query: "acme" };

    it("gives each account its own assistant chats and saved alert views", () => {
      saveChats("ann", [chat]);
      local.setItem(accountKey("uncoil.alerts.savedViews", "ann"), JSON.stringify([view]));
      expect(loadChats("bob")).toEqual([]);
      expect(readSaved("bob")).toEqual([]);
      expect(loadChats("ann")).toMatchObject([{ id: "c1" }]);
      expect(readSaved("ann")).toEqual([view]);
    });

    it("removes lists saved without an account instead of giving them to anyone", () => {
      local.setItem("uncoil.assistant.chats", JSON.stringify([chat]));
      local.setItem("uncoil.alerts.savedViews", JSON.stringify([view]));
      dropUnownedLists();
      expect(loadChats("bob")).toEqual([]);
      expect(local.getItem("uncoil.assistant.chats")).toBeNull();
      expect(local.getItem("uncoil.alerts.savedViews")).toBeNull();
    });

    it("drops an unfinished setup when another account signs in, and keeps it for the same one", () => {
      claimSetupFor("ann");
      setOneTimeApiKey(fakeKey);
      session.setItem("uncoil.onboarding.projectName", "Support bot");
      claimSetupFor("ann");
      expect(getOneTimeApiKey()).toBe(fakeKey);
      claimSetupFor("bob");
      expect(hasOneTimeApiKey()).toBe(false);
      expect(session.getItem("uncoil.onboarding.projectName")).toBeNull();
    });
  });

  describe("one-time key", () => {
    it("stores and returns the value", () => {
      expect(hasOneTimeApiKey()).toBe(false);
      setOneTimeApiKey(fakeKey);
      expect(getOneTimeApiKey()).toBe(fakeKey);
      expect(hasOneTimeApiKey()).toBe(true);
    });

    it("restores the value from session storage after memory is cleared", () => {
      setOneTimeApiKey(fakeKey);
      const stored = session.getItem("uncoil.onboarding.apiKey");
      // Simulate a reload: memory empty, storage intact.
      clearOneTimeApiKey();
      session.setItem("uncoil.onboarding.apiKey", stored ?? "");
      expect(hasOneTimeApiKey()).toBe(true);
      expect(getOneTimeApiKey()).toBe(fakeKey);
    });

    it("clears memory and storage", () => {
      setOneTimeApiKey(fakeKey);
      clearOneTimeApiKey();
      expect(getOneTimeApiKey()).toBe("");
      expect(hasOneTimeApiKey()).toBe(false);
      expect(session.getItem("uncoil.onboarding.apiKey")).toBeNull();
    });

    it("works in memory only when window is unavailable", () => {
      vi.stubGlobal("window", undefined);
      setOneTimeApiKey(fakeKey);
      expect(getOneTimeApiKey()).toBe(fakeKey);
      expect(hasOneTimeApiKey()).toBe(true);
      clearOneTimeApiKey();
      expect(hasOneTimeApiKey()).toBe(false);
    });
  });

  describe("one-time key still current", () => {
    it("keeps the key while the project's key ends the same way", () => {
      expect(oneTimeKeyMatches("uncoil_sk_live_eu_abcd1234", "1234")).toBe(true);
    });

    it("drops the key once a terminal sign-in has replaced the project's key", () => {
      expect(oneTimeKeyMatches("uncoil_sk_live_eu_abcd1234", "9z9z")).toBe(false);
    });

    it("keeps the key while the project's key ending is still loading", () => {
      expect(oneTimeKeyMatches("uncoil_sk_live_eu_abcd1234", undefined)).toBe(true);
    });
  });

  describe("subscriptions", () => {
    it("notifies on set and clear, and stops after unsubscribe", () => {
      const listener = vi.fn();
      const unsubscribe = subscribeToOneTimeApiKey(listener);
      setOneTimeApiKey(fakeKey);
      clearOneTimeApiKey();
      expect(listener).toHaveBeenCalledTimes(2);
      unsubscribe();
      setOneTimeApiKey(fakeKey);
      expect(listener).toHaveBeenCalledTimes(2);
    });

    it("notifies on return path and dismissal changes", () => {
      const listener = vi.fn();
      const unsubscribe = subscribeToOneTimeApiKey(listener);
      setReturnPath("/dashboard/abc");
      clearReturnPath();
      dismissOnboarding();
      expect(listener).toHaveBeenCalledTimes(3);
      unsubscribe();
    });
  });

  describe("return path", () => {
    it("is empty by default", () => {
      expect(getReturnPath()).toBe("");
    });

    it("round-trips a path and clears it", () => {
      setReturnPath("/dashboard/abc/runs");
      expect(getReturnPath()).toBe("/dashboard/abc/runs");
      clearReturnPath();
      expect(getReturnPath()).toBe("");
    });

    it("keeps only in-app paths and falls back to the dashboard for outside addresses", () => {
      setReturnPath("https://example.com");
      expect(getReturnPath()).toBe("/dashboard");
      setReturnPath("//example.com/x");
      expect(getReturnPath()).toBe("/dashboard");
    });

    it("normalizes the no-project dashboard path", () => {
      setReturnPath("/dashboard/no-project");
      expect(getReturnPath()).toBe("/dashboard");
    });

    it("is a no-op without window", () => {
      vi.stubGlobal("window", undefined);
      const listener = vi.fn();
      const unsubscribe = subscribeToOneTimeApiKey(listener);
      setReturnPath("/dashboard/abc");
      clearReturnPath();
      expect(getReturnPath()).toBe("");
      expect(listener).not.toHaveBeenCalled();
      unsubscribe();
    });
  });

  describe("dismissal", () => {
    it("defaults to not dismissed and persists once dismissed", () => {
      expect(hasDismissedOnboarding()).toBe(false);
      dismissOnboarding();
      expect(hasDismissedOnboarding()).toBe(true);
      expect(local.getItem("uncoil.onboarding.dismissed")).toBe("true");
    });

    it("only treats the exact value true as dismissed", () => {
      local.setItem("uncoil.onboarding.dismissed", "yes");
      expect(hasDismissedOnboarding()).toBe(false);
    });

    it("returns false without window", () => {
      vi.stubGlobal("window", undefined);
      expect(hasDismissedOnboarding()).toBe(false);
    });
  });

  describe("secondsSinceSignup", () => {
    const now = Date.parse("2026-11-26T12:10:00Z");

    it("counts whole seconds from the account creation time", () => {
      expect(secondsSinceSignup(new Date("2026-11-26T12:00:00Z"), now)).toBe(600);
      expect(secondsSinceSignup("2026-11-26T12:09:59.400Z", now)).toBe(0);
    });

    it("returns null when the creation time is missing, invalid or in the future", () => {
      expect(secondsSinceSignup(undefined, now)).toBeNull();
      expect(secondsSinceSignup("not a date", now)).toBeNull();
      expect(secondsSinceSignup(new Date(now + 5_000), now)).toBeNull();
    });
  });

  describe("the .env files the setup page names", () => {
    it("are the files the SDK reads the key from", () => {
      const dir = mkdtempSync(join(tmpdir(), "uncoil-env-note-"));
      const name = "UNCOIL_ENV_NOTE_CHECK";
      try {
        for (const file of [".env.local", ".env"]) {
          delete process.env[name];
          writeFileSync(join(dir, file), `${name}=from-${file}\n`);
          loadUncoilEnv(dir, [file]);
          expect(process.env[name]).toBe(`from-${file}`);
          rmSync(join(dir, file));
        }
      } finally {
        delete process.env[name];
        rmSync(dir, { recursive: true, force: true });
      }
    });
  });
});
