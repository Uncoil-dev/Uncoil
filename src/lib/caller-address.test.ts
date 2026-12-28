import { afterEach, describe, expect, it, vi } from "vitest";
import { CALLER_HEADER, readCaller, signCaller, visitorAddress } from "./caller-address";

vi.mock("@/lib/auth-server", () => ({ handler: { POST: async (request: Request) => Response.json({ caller: request.headers.get(CALLER_HEADER), body: await request.text() }) } }));
const { POST } = await import("@/app/(frontend)/api/auth/[...all]/route");

afterEach(() => { vi.unstubAllEnvs(); });

describe("the visitor's address sent to the sign-in service", () => {
  it("is believed only with our signature, unchanged and fresh", async () => {
    const signed = await signCaller("203.0.113.5", "secret", 1_000);
    expect(await readCaller(signed, "secret", 2_000)).toBe("203.0.113.5");
    expect(await readCaller(signed.replace("203.0.113.5", "203.0.113.6"), "secret", 2_000)).toBeNull();
    expect(await readCaller(signed, "other", 2_000)).toBeNull();
    expect(await readCaller(signed, "secret", 10 * 60_000)).toBeNull();
    expect(await readCaller("203.0.113.5", "secret")).toBeNull();
  });

  it("treats one IPv6 connection as one visitor and never takes our own proxy for a visitor", () => {
    expect(visitorAddress("203.0.113.5")).toBe("203.0.113.5");
    expect(visitorAddress("::ffff:203.0.113.5")).toBe("203.0.113.5");
    expect(visitorAddress("2001:db8:1:2::9")).toBe(visitorAddress("2001:db8:1:2:aaaa:bbbb:cccc:dddd"));
    expect(visitorAddress("2001:db8:1:3::9")).not.toBe(visitorAddress("2001:db8:1:2::9"));
    for (const own of ["10.0.1.4", "172.18.0.3", "192.168.1.1", "127.0.0.1", "100.64.0.2", "::1", "fd00::1", "fe80::1", "unknown", ""]) expect(visitorAddress(own)).toBeNull();
  });

  it("is the one our proxy saw, never one the visitor made up", async () => {
    vi.stubEnv("EVALUATION_INTERNAL_SECRET", "secret");
    const send = async (headers: Record<string, string>) =>
      (await POST(new Request("http://localhost/api/auth/sign-in/email", { method: "POST", body: "{}", headers }))).json() as Promise<{ caller: string | null; body: string }>;
    const sent = await send({ "x-forwarded-for": "1.1.1.1, 203.0.113.5", [CALLER_HEADER]: "made up" });
    expect(await readCaller(sent.caller, "secret")).toBe("203.0.113.5");
    expect(sent.body).toBe("{}");
    expect((await send({ "x-forwarded-for": "172.18.0.1", [CALLER_HEADER]: "made up" })).caller).toBeNull();
  });
});
