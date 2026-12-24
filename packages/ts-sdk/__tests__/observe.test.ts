import { describe, it, expect, afterEach, vi } from "vitest";
import { UncoilClient, observe } from "../src/index";

afterEach(() => { vi.unstubAllGlobals(); });

/** A real client whose POSTs are captured instead of sent. */
function recordingClient() {
  const sent: Array<Record<string, unknown>> = [];
  vi.stubGlobal("fetch", async (_url: string, init: { body: string }) => { sent.push(JSON.parse(init.body)); return new Response("{}"); });
  return { client: new UncoilClient({ apiKey: "uncoil_sk_live_eu_test" }), sent };
}

describe("observe", () => {
  it("names the step from options.name before the function name", async () => {
    const { client, sent } = recordingClient();
    await observe(function fetchDoc() { return 1; }, { name: "load", client })();
    expect(sent[0]?.toolName).toBe("load");
  });

  it("keeps `this` for a wrapped method", async () => {
    const { client } = recordingClient();
    class Store { docs = 3; count = observe(this.size, { client }); size() { return this.docs; } }
    await expect(new Store().count()).resolves.toBe(3);
  });

  it("names the step after the function when no name is given", async () => {
    const { client, sent } = recordingClient();
    await observe(function fetchDoc() { return 1; }, { client })();
    expect(sent[0]?.toolName).toBe("fetchDoc");
  });

  it("falls back to step for an anonymous function", async () => {
    const { client, sent } = recordingClient();
    await observe(() => 1, { client })();
    expect(sent[0]?.toolName).toBe("step");
  });

  it("records the arguments as input", async () => {
    const { client, sent } = recordingClient();
    await observe((url: string, page: number) => `${url}#${page}`, { client })("a", 2);
    expect(sent[0]).toMatchObject({ input: '["a",2]', output: "a#2" });
  });

  it("records no input when captureInput is false", async () => {
    const { client, sent } = recordingClient();
    await observe((password: string) => password.length, { client, captureInput: false })("hunter2");
    expect(sent[0]?.input).toBe("");
    expect(sent[0]?.output).toBe("7");
  });

  it("records a thrown error and rethrows it", async () => {
    const { client, sent } = recordingClient();
    const error = new RangeError("too far");
    const wrapped = observe(async function move() { throw error; }, { client });
    await expect(wrapped()).rejects.toBe(error);
    // The second one ends the run, because the function was not called inside an agent.
    expect(sent.map((step) => step.spanType)).toEqual(["span", "error"]);
    expect(sent[0]).toMatchObject({ toolName: "move", errorType: "RangeError", errorMessage: "too far" });
  });
});

describe("observe overhead budget", () => {
  const SPANS = 10_000;
  const BUDGET_MS_PER_SPAN = 0.2;

  it("adds under the budget per span with an instant transport", async () => {
    let posted = 0;
    vi.stubGlobal("fetch", async () => { posted++; return new Response("{}"); });
    const client = new UncoilClient({ apiKey: "uncoil_sk_live_xxxxxxxxxxxx" });
    const work = (n: number) => n + 1;
    const wrapped = observe(work, { client });
    for (let i = 0; i < 500; i++) await wrapped(i); // warm up

    let start = performance.now();
    for (let i = 0; i < SPANS; i++) await work(i);
    const bare = performance.now() - start;
    start = performance.now();
    for (let i = 0; i < SPANS; i++) await wrapped(i);
    const added = (performance.now() - start - bare) / SPANS;

    console.log(`ts overhead: ${added.toFixed(4)} ms/span over ${SPANS} spans (budget ${BUDGET_MS_PER_SPAN})`);
    expect(posted).toBeGreaterThanOrEqual(SPANS);
    expect(added).toBeLessThan(BUDGET_MS_PER_SPAN);
  });

  it("never blocks the caller when the network is dead", async () => {
    vi.stubGlobal("fetch", () => new Promise(() => {})); // never settles
    const client = new UncoilClient({ apiKey: "uncoil_sk_live_xxxxxxxxxxxx" });
    const wrapped = observe((n: number) => n * 2, { client });
    const start = performance.now();
    for (let i = 0; i < 2_000; i++) expect(await wrapped(i)).toBe(i * 2);
    const perSpan = (performance.now() - start) / 2_000;
    console.log(`ts dead-network: ${perSpan.toFixed(4)} ms/span`);
    expect(perSpan).toBeLessThan(BUDGET_MS_PER_SPAN * 5);
  });
});
