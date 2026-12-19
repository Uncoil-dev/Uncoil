import { NextRequest } from "next/server";
import { ConvexError } from "convex/values";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mutation = vi.fn();
const consumeRateLimit = vi.fn();

vi.mock("@/lib/convex", () => ({ getConvexClient: () => ({ mutation }) }));
vi.mock("@/lib/redis-cache", () => ({ consumeRateLimit: (...args: unknown[]) => consumeRateLimit(...args) }));

const { POST } = await import("./route");

const valid = { name: "Ada", email: "ada@example.com", message: "Hello" };

function post(body: Record<string, unknown>, form = false) {
  const init = form
    ? { body: new URLSearchParams(body as Record<string, string>), headers: { "content-type": "application/x-www-form-urlencoded", "x-forwarded-for": "203.0.113.7" } }
    : { body: JSON.stringify(body), headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.7" } };
  return POST(new NextRequest("http://localhost/api/leads", { method: "POST", ...init }));
}

beforeEach(() => {
  mutation.mockReset().mockResolvedValue("lead_1");
  consumeRateLimit.mockReset().mockResolvedValue({ allowed: true });
});

describe("POST /api/leads", () => {
  it("stores a valid JSON submission", async () => {
    const res = await post(valid);
    expect(res.status).toBe(200);
    expect(mutation).toHaveBeenCalledTimes(1);
  });

  it("rejects a body over 16,000 characters", async () => {
    const res = await post({ ...valid, message: "x".repeat(16_001) });
    expect(res.status).toBe(422);
    expect(mutation).not.toHaveBeenCalled();
  });

  it("redirects an oversized browser form post to the error page", async () => {
    const res = await post({ ...valid, message: "x".repeat(16_001) }, true);
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toContain("/contact?submitted=error");
    expect(mutation).not.toHaveBeenCalled();
  });

  it("answers 200 without storing when the honeypot is filled", async () => {
    const res = await post({ ...valid, website: "https://spam.example" });
    expect(res.status).toBe(200);
    expect(mutation).not.toHaveBeenCalled();
  });

  it("redirects a filled honeypot on a browser form post without storing it", async () => {
    const res = await post({ ...valid, website: "https://spam.example" }, true);
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toContain("/contact?submitted=success");
    expect(mutation).not.toHaveBeenCalled();
  });

  it("redirects a stored browser form post with 303 so the browser does not re-POST", async () => {
    const res = await post(valid, true);
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toContain("/contact?submitted=success");
  });

  it("returns 422 for invalid input", async () => {
    const res = await post({ ...valid, email: "not-an-email" });
    expect(res.status).toBe(422);
    expect(mutation).not.toHaveBeenCalled();
  });

  it("redirects invalid browser form input to the error page", async () => {
    const res = await post({ ...valid, email: "not-an-email" }, true);
    expect(res.headers.get("location")).toContain("/contact?submitted=error");
    expect(mutation).not.toHaveBeenCalled();
  });

  it("returns 429 when the same address is rate limited", async () => {
    consumeRateLimit.mockResolvedValueOnce({ allowed: true }).mockResolvedValueOnce({ allowed: false });
    expect((await post(valid)).status).toBe(200);
    const second = await post(valid);
    expect(second.status).toBe(429);
    expect(mutation).toHaveBeenCalledTimes(1);
    expect(consumeRateLimit.mock.calls[1][0]).toBe("uncoil:lead:203.0.113.7");
  });

  it("returns 429 when the backend throttles a repeat sender", async () => {
    mutation.mockRejectedValueOnce(new ConvexError("Too many requests"));
    const res = await post(valid);
    expect(res.status).toBe(429);
  });

  it("names a contact request without a name as a website visitor", async () => {
    await post({ email: "ada@example.com", message: "Hello" });
    expect(mutation.mock.calls[0][1]).toMatchObject({ name: "Website visitor" });
  });
});

it("acknowledges the browser contact probe without storing it or spending a visitor rate limit", async () => {
  const probe = { ...valid, name: "Browser Test", email: "lead-1797426316741@example.com" };
  expect(await (await post(probe)).json()).toEqual({ ok: true });
  expect(mutation).not.toHaveBeenCalled();
  expect(consumeRateLimit).not.toHaveBeenCalled();
  await post({ ...probe, email: "lead-1797426316741@acme.io" });
  expect(mutation).toHaveBeenCalledTimes(1);
});
