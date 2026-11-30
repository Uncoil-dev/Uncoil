import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";

vi.mock("@/lib/stripe", () => ({ getStripe: () => { throw new Error("Stripe must not be reached"); } }));

function post(body: string) {
  return new Request("http://localhost/api/health-report/submit", { method: "POST", body });
}

describe("POST /api/health-report/submit", () => {
  beforeEach(() => {
    vi.stubEnv("STRIPE_SECRET_KEY", ["sk", "test", "placeholder"].join("_"));
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("answers 400 for bodies that are not JSON objects", async () => {
    for (const raw of ["not json", "null", "[]", "42", '"cs_x"']) {
      const res = await POST(post(raw));
      expect(res.status, raw).toBe(400);
      expect(await res.json()).toEqual({ error: "Invalid request" });
    }
  });
});
