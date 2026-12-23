import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const addCrashDigestEntry = vi.fn();
const takeCrashDigestEntries = vi.fn();
const sendTransactionalEmail = vi.fn();

vi.mock("@/lib/redis-cache", () => ({
  addCrashDigestEntry: (...args: unknown[]) => addCrashDigestEntry(...args),
  takeCrashDigestEntries: (...args: unknown[]) => takeCrashDigestEntries(...args),
}));
vi.mock("@/lib/transactional-email", () => ({ sendTransactionalEmail: (...args: unknown[]) => sendTransactionalEmail(...args) }));

import { buildCrashDigest, crashFingerprint, reportCrash, reportHandledError, scrub, sendCrashDigest } from "./crash-report";

describe("scrub", () => {
  it("redacts emails and key-like tokens", () => {
    const key = "uncoil_sk_live_" + "abcdef123456";
    const out = scrub(`user a.b@example.com used ${key} and Bearer ` + "tokentoken99");
    expect(out).toBe("user [email] used [key] and [key]");
  });

  it("leaves ordinary text alone", () => {
    expect(scrub("TypeError: x is undefined")).toBe("TypeError: x is undefined");
  });
});

describe("crashFingerprint", () => {
  const base = { source: "server" as const, message: "boom", stack: "Error: boom\n    at foo (a.js:1:1)\n    at bar" };

  it("is a stable 16 char hex string", () => {
    expect(crashFingerprint(base)).toMatch(/^[0-9a-f]{16}$/);
    expect(crashFingerprint(base)).toBe(crashFingerprint({ ...base }));
  });

  it("differs by source, message, or first frame", () => {
    const fp = crashFingerprint(base);
    expect(crashFingerprint({ ...base, source: "browser" })).not.toBe(fp);
    expect(crashFingerprint({ ...base, message: "other" })).not.toBe(fp);
    expect(crashFingerprint({ ...base, stack: "Error\n    at baz (b.js:2:2)" })).not.toBe(fp);
  });

  it("ignores Convex document ids so the same write conflict on different rows sends one email", () => {
    const conflict = (id: string) => ({ ...base, message: `POST /api/ingest span storage: {"code":"OptimisticConcurrencyControlFailure","message":"Documents changed: ${id}"}` });
    expect(crashFingerprint(conflict("j575nz63nhrb74cbg00ajzpj9n8m2es6"))).toBe(crashFingerprint(conflict("n97bw2147xd9nc013fes7qr3gh8m2jcf")));
  });

  it("gives the server error and the browser screen it caused one fingerprint through the shared digest", () => {
    const server = { ...base, message: "fetch failed", digest: "2093848112" };
    const browser = { source: "browser" as const, message: "An error occurred in the Server Components render.", stack: "Error\n    at x (page.js:1:1)", digest: "2093848112" };
    expect(crashFingerprint(browser)).toBe(crashFingerprint(server));
    expect(crashFingerprint({ ...browser, digest: "other" })).not.toBe(crashFingerprint(server));
  });

  it("ignores per-request ids so repeats share one fingerprint", () => {
    const a = { ...base, message: "POST /api/ingest span storage: [Request ID: d74de3d675bd3476] Server Error" };
    const b = { ...base, message: "POST /api/ingest span storage: [Request ID: be8704ed23889a09] Server Error" };
    expect(crashFingerprint(a)).toBe(crashFingerprint(b));
  });
});

const entry = (over: Partial<import("@/lib/redis-cache").CrashDigestEntry> = {}) => ({
  fingerprint: "aaaa", source: "server", route: "/api/x", message: "boom", stack: "Error: boom\n    at foo (a.js:1:1)", digest: "", count: 1,
  firstSeen: Date.UTC(2026, 11, 15, 9, 5), lastSeen: Date.UTC(2026, 11, 15, 9, 40), ...over,
});

describe("reportCrash", () => {
  beforeEach(() => {
    addCrashDigestEntry.mockReset().mockResolvedValue(undefined);
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());

  it("queues a scrubbed entry and sends no email", async () => {
    expect(await reportCrash({ source: "browser", message: "fail for me@example.com", route: "/x" })).toEqual({ queued: true });
    const queued = addCrashDigestEntry.mock.calls[0][0];
    expect(queued.message).toBe("fail for [email]");
    expect(queued.count).toBe(1);
    expect(sendTransactionalEmail).not.toHaveBeenCalled();
  });

  it("gives repeats of one error the same fingerprint so they add to one count", async () => {
    await reportCrash({ source: "server", message: "x [Request ID: aaaaaaaaaaaaaaaa]" });
    await reportCrash({ source: "server", message: "x [Request ID: bbbbbbbbbbbbbbbb]" });
    expect(addCrashDigestEntry.mock.calls[0][0].fingerprint).toBe(addCrashDigestEntry.mock.calls[1][0].fingerprint);
  });

  it("does not throw when Redis is down", async () => {
    addCrashDigestEntry.mockRejectedValueOnce(new Error("down"));
    expect(await reportCrash({ source: "server", message: "x" })).toEqual({ queued: false, reason: "error" });
  });
});

describe("crash digest", () => {
  beforeEach(() => {
    takeCrashDigestEntries.mockReset();
    addCrashDigestEntry.mockReset().mockResolvedValue(undefined);
    sendTransactionalEmail.mockReset().mockResolvedValue(undefined);
  });

  it("lists errors most frequent first with counts and times", () => {
    const mail = buildCrashDigest([entry({ fingerprint: "b", message: "rare" }), entry({ fingerprint: "c", message: "common <b>", count: 7 })]);
    expect(mail.subject).toBe("Uncoil errors: 2 new errors, 8 in total");
    expect(mail.text.indexOf("common")).toBeLessThan(mail.text.indexOf("rare"));
    expect(mail.text).toContain("7x, first 2026-12-15 09:05 UTC, last 2026-12-15 09:40 UTC");
    expect(mail.html).toContain("common &lt;b>");
  });

  it("sends one mail to admin for the whole batch", async () => {
    takeCrashDigestEntries.mockResolvedValue([entry(), entry({ fingerprint: "b", message: "other" })]);
    expect(await sendCrashDigest()).toEqual({ sent: true, errors: 2 });
    expect(sendTransactionalEmail).toHaveBeenCalledTimes(1);
    expect(sendTransactionalEmail.mock.calls[0][0].to).toBe("admin@uncoil.dev");
  });

  it("mails nobody from a self-hosted copy that has not named an address", async () => {
    vi.resetModules();
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://traces.acme.example");
    try {
      const copy = await import("./crash-report");
      takeCrashDigestEntries.mockResolvedValue([entry()]);
      expect(await copy.sendCrashDigest()).toEqual({ sent: false, errors: 1 });
      expect(sendTransactionalEmail).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllEnvs();
      vi.resetModules();
    }
  });

  it("sends nothing when no error is waiting", async () => {
    takeCrashDigestEntries.mockResolvedValue([]);
    expect(await sendCrashDigest()).toEqual({ sent: false, errors: 0 });
    expect(sendTransactionalEmail).not.toHaveBeenCalled();
  });

  it("puts the errors back when sending fails so the next digest has them", async () => {
    takeCrashDigestEntries.mockResolvedValue([entry()]);
    sendTransactionalEmail.mockRejectedValueOnce(new Error("down"));
    await expect(sendCrashDigest()).rejects.toThrow("down");
    expect(addCrashDigestEntry).toHaveBeenCalledWith(expect.objectContaining({ fingerprint: "aaaa", count: 1 }));
  });
});

describe("the page of a crash", () => {
  afterEach(() => vi.restoreAllMocks());

  it("is kept without what follows the question mark, where a key can be", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    addCrashDigestEntry.mockReset().mockResolvedValue(undefined);
    await reportCrash({ source: "server", message: "boom", route: "/api/webhooks/retell?key=uncoil_sk_live_eu_secret123&client=Ann" });
    expect(addCrashDigestEntry.mock.calls[0][0].route).toBe("/api/webhooks/retell");
    expect(JSON.stringify(log.mock.calls)).not.toContain("secret123");
  });
});

describe("reportHandledError", () => {
  beforeEach(() => {
    addCrashDigestEntry.mockReset().mockResolvedValue(undefined);
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubEnv("NODE_ENV", "production");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("names the network cause behind a bare fetch failure", async () => {
    const cause = Object.assign(new Error("connect EHOSTUNREACH 10.0.0.1:443"), { code: "EHOSTUNREACH" });
    await reportHandledError("GET /x", new TypeError("fetch failed", { cause }));
    const queued = addCrashDigestEntry.mock.calls[0][0];
    expect(queued.message).toContain("GET /x: fetch failed (EHOSTUNREACH)");
    expect(queued.stack).toContain("connect EHOSTUNREACH 10.0.0.1:443");
  });
});
