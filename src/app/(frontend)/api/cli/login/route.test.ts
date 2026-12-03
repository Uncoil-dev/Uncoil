import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mutation = vi.fn();
vi.mock("@/lib/convex", () => ({ getConvexClient: () => ({ mutation }) }));
vi.mock("@/lib/cli-login", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/cli-login")>()),
  overLimit: async () => false,
}));

const start = await import("./start/route");
const poll = await import("./poll/route");

const call = (handler: (request: NextRequest) => Promise<Response>, body: string) =>
  handler(new NextRequest("http://localhost/api/cli/login", { method: "POST", body, headers: { "content-type": "application/json" } }));

describe("CLI login routes", () => {
  it.each(["null", "[]", "42", '"text"'])("start answers 422 JSON for the non-object body %s", async (body) => {
    const response = await call(start.POST, body);
    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({ error: "Invalid JSON body" });
    expect(mutation).not.toHaveBeenCalled();
  });

  it.each(["null", "[]", "42", '"text"'])("poll answers 422 JSON for the non-object body %s", async (body) => {
    const response = await call(poll.POST, body);
    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({ error: "Invalid JSON body" });
    expect(mutation).not.toHaveBeenCalled();
  });

  it("poll answers a retryable 503 and logs the cause when the database call fails", async () => {
    mutation.mockRejectedValueOnce(new Error("backend down"));
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const response = await call(poll.POST, JSON.stringify({ deviceCode: "d".repeat(43) }));
    expect(response.status).toBe(503);
    expect(response.headers.get("Retry-After")).toBe("5");
    expect(await response.json()).toEqual({ error: "Uncoil could not check the sign-in right now." });
    expect(logged).toHaveBeenCalledWith("Terminal sign-in poll failed", expect.any(Error));
    logged.mockRestore();
  });
});
