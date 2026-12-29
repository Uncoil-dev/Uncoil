// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("convex/react", () => ({ useMutation: () => async () => undefined, useQuery: () => undefined }));
import { gateView, holdsTraces } from "./first-run-gate";

const answer = (body: unknown, status = 200) => vi.stubGlobal("fetch", vi.fn(async () => Response.json(body, { status })));
afterEach(() => { vi.unstubAllGlobals(); });

describe("FirstRunGate", () => {
  it("asks for setup only in a project that never ran and holds no traces", () => {
    expect(gateView(true, false)).toBe("setup");
    expect(gateView(true, null)).toBe("checking");
    expect(gateView(true, true)).toBe("page");
    expect(gateView(false, false)).toBe("page");
  });

  it("counts sample data as traces, and leaves a failed check to the page itself", async () => {
    answer({ total: 0 });
    expect(await holdsTraces("p1")).toBe(false);
    answer({ total: 24 });
    expect(await holdsTraces("p1")).toBe(true);
    answer({ error: "down" }, 503);
    expect(await holdsTraces("p1")).toBe(true);
  });
});
