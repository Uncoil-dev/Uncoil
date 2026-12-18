import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { syncInngestFunctions } from "./inngest-self-sync";

let server: Server | undefined;

function serve(statuses: number[]) {
  const seen: string[] = [];
  server = createServer((req, res) => {
    seen.push(`${req.method} ${req.url}`);
    res.statusCode = statuses[Math.min(seen.length - 1, statuses.length - 1)];
    res.end(JSON.stringify({ message: "ok", modified: true }));
  });
  return new Promise<{ port: string; seen: string[] }>((resolve) => {
    server!.listen(0, "127.0.0.1", () => resolve({ port: String((server!.address() as AddressInfo).port), seen }));
  });
}

afterEach(() => new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve())));

describe("syncInngestFunctions", () => {
  it("retries the serve route until the sync succeeds", async () => {
    const { port, seen } = await serve([503, 200]);
    const failures: string[] = [];

    const ok = await syncInngestFunctions({ port, attempts: 5, delayMs: 1, onFailure: (m) => void failures.push(m) });

    expect(ok).toBe(true);
    expect(seen).toEqual(["PUT /api/inngest", "PUT /api/inngest"]);
    expect(failures).toEqual([]);
  });

  it("reports one failure with the last error when every attempt fails", async () => {
    const { port, seen } = await serve([500]);
    const failures: string[] = [];

    const ok = await syncInngestFunctions({ port, attempts: 3, delayMs: 1, onFailure: (m) => void failures.push(m) });

    expect(ok).toBe(false);
    expect(seen).toHaveLength(3);
    expect(failures).toHaveLength(1);
    expect(failures[0]).toContain("HTTP 500");
  });
});
