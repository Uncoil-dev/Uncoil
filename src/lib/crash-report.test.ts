import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const consumeRateLimit = vi.fn();
const sendTransactionalEmail = vi.fn();

vi.mock("@/lib/redis-cache", () => ({ consumeRateLimit: (...args: unknown[]) => consumeRateLimit(...args) }));
vi.mock("@/lib/transactional-email", () => ({ sendTransactionalEmail: (...args: unknown[]) => sendTransactionalEmail(...args) }));

import { crashFingerprint, reportCrash, reportHandledError, scrub } from "./crash-report";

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

describe("reportCrash", () => {
  beforeEach(() => {
    consumeRateLimit.mockReset().mockResolvedValue({ allowed: true });
    sendTransactionalEmail.mockReset().mockResolvedValue(undefined);
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());

  it("sends a scrubbed, escaped email", async () => {
    const result = await reportCrash({ source: "browser", message: "fail for me@example.com <b>", route: "/x" });
    expect(result).toEqual({ emailed: true });
    const mail = sendTransactionalEmail.mock.calls[0][0];
    expect(mail.text).toContain("Where: browser /x");
    expect(mail.text).not.toContain("me@example.com");
    expect(mail.html).toContain("&lt;b>");
    expect(mail.subject).toContain("Uncoil crash:");
  });

  it("skips duplicates", async () => {
    consumeRateLimit.mockResolvedValueOnce({ allowed: false });
    expect(await reportCrash({ source: "server", message: "x" })).toEqual({ emailed: false, reason: "duplicate" });
    expect(sendTransactionalEmail).not.toHaveBeenCalled();
  });

  it("throttles when the global limit is hit", async () => {
    consumeRateLimit.mockResolvedValueOnce({ allowed: true }).mockResolvedValueOnce({ allowed: false });
    expect(await reportCrash({ source: "server", message: "x" })).toEqual({ emailed: false, reason: "throttled" });
  });

  it("reports an error result when sending fails", async () => {
    sendTransactionalEmail.mockRejectedValueOnce(new Error("down"));
    expect(await reportCrash({ source: "server", message: "x" })).toEqual({ emailed: false, reason: "error" });
  });
});

describe("reportHandledError", () => {
  beforeEach(() => {
    consumeRateLimit.mockReset().mockResolvedValue({ allowed: true });
    sendTransactionalEmail.mockReset().mockResolvedValue(undefined);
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
    const mail = sendTransactionalEmail.mock.calls[0][0];
    expect(mail.subject).toContain("GET /x: fetch failed (EHOSTUNREACH)");
    expect(mail.text).toContain("connect EHOSTUNREACH 10.0.0.1:443");
  });
});
