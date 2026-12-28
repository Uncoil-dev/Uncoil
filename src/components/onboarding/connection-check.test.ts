import { afterEach, describe, expect, it, vi } from "vitest";
import { probeFailureMessage, readCloudHealth, sendTestRun } from "./connection-check";

describe("readCloudHealth", () => {
  it("tells our own outage from a browser that cannot reach us", async () => {
    expect(await readCloudHealth(async () => new Response("{}", { status: 503 }))).toBe("down");
    expect(await readCloudHealth(async () => new Response("{}", { status: 200 }))).toBe("healthy");
    expect(await readCloudHealth(async () => { throw new TypeError("Failed to fetch"); })).toBe("unreachable");
  });
});

describe("sendTestRun", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("sends a run marked as our own check, and gives a refusal in plain words", async () => {
    vi.stubGlobal("window", { location: { origin: "https://eu.cloud.uncoil.dev" } });
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response("{}")).mockResolvedValueOnce(new Response("{}", { status: 401 })).mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await sendTestRun("key_1", fetcher);
    const [url, init] = fetcher.mock.calls[0];
    expect(url).toBe("https://eu.cloud.uncoil.dev/api/ingest");
    expect(JSON.parse(String(init?.body)).runId).toMatch(/^onboarding-/);
    await expect(sendTestRun("key_1", fetcher)).rejects.toThrow("did not recognise this key");
    await expect(sendTestRun("key_1", fetcher)).rejects.toThrow("could not be sent");
  });
});

describe("probeFailureMessage", () => {
  it("tells people to copy the key again or make a new one on 401", () => {
    expect(probeFailureMessage(401)).toMatch(/copy the key again or make a new one/i);
  });

  it("explains that a 403 key is paused and can be turned back on", () => {
    expect(probeFailureMessage(403)).toMatch(/paused.*turn it back on/i);
  });

  it("asks people to wait on 429", () => {
    expect(probeFailureMessage(429)).toMatch(/wait a minute/i);
  });

  it("owns server errors", () => {
    for (const status of [500, 502, 503]) expect(probeFailureMessage(status)).toMatch(/on our side.*try again/i);
  });

  it("never shows a bare status code", () => {
    for (const status of [400, 401, 403, 404, 429, 500]) expect(probeFailureMessage(status)).not.toMatch(/HTTP \d{3}/);
  });

  it("keeps the server's reason for other statuses", () => {
    expect(probeFailureMessage(422, "Invalid span payload")).toContain("Invalid span payload");
  });
});
