import { beforeEach, describe, expect, it, vi } from "vitest";
import { UncoilClient, observe, traceAgent } from "../src/index";
import { traceTools } from "../src/integrations/tools";

const all: any[] = [];
// Outside a trace each call also emits an implicit root span; assert on the tool spans only.
const spans = () => all.filter((r) => !r.metadata?.implicitRoot);
const telemetry = new UncoilClient({ apiKey: "test-key" });
telemetry.ingest = vi.fn(async (data: any) => {
  all.push({ ...data });
});
beforeEach(() => all.splice(0));

describe("traceTools", () => {
  it("keeps keys and results while recording a tool span per call", async () => {
    const tools = traceTools(
      { add: (a: number, b: number) => a + b, lookup: async (q: string) => `found ${q}` },
      { client: telemetry },
    );
    expect(Object.keys(tools)).toEqual(["add", "lookup"]);
    expect(tools.add(2, 3)).toBe(5);
    expect(await tools.lookup("x")).toBe("found x");
    expect(spans()).toHaveLength(2);
    expect(spans()[0]).toMatchObject({ spanType: "tool_call", toolName: "add", input: [2, 3], output: 5 });
    expect(spans()[1]).toMatchObject({ toolName: "lookup", input: "x", output: "found x" });
  });

  it("wraps execute on tool objects without mutating the original", async () => {
    const original = { description: "d", execute: vi.fn(async function (this: any, i: any) { return `${this.description}:${i.q}`; }) };
    const { search } = traceTools({ search: original }, { client: telemetry });
    expect(search).not.toBe(original);
    expect(search.description).toBe("d");
    expect(await search.execute({ q: "a" })).toBe("d:a");
    expect(original.execute).toHaveBeenCalledTimes(1);
    expect(spans()[0]).toMatchObject({ toolName: "search", output: "d:a" });
  });

  it("records only the input of a tool object, not the conversation the framework passes along", async () => {
    const execute = vi.fn(async (input: { q: string }, _context?: unknown) => input.q);
    const { search } = traceTools({ search: { execute } }, { client: telemetry });
    const context = { toolCallId: "c1", messages: [{ role: "user", content: "a long conversation" }] };
    await search.execute({ q: "a" }, context);
    expect(execute).toHaveBeenCalledWith({ q: "a" }, context);
    expect(spans()[0].input).toEqual({ q: "a" });
  });

  it("keeps every argument of a tool object the app calls itself", async () => {
    const { search } = traceTools({ search: { execute: async (_q: string, _options: object) => "ok" } }, { client: telemetry });
    await search.execute("cats", { limit: 3 });
    expect(spans()[0].input).toEqual(["cats", { limit: 3 }]);
  });

  it("passes through values that are not tools", () => {
    const value = { name: "config" };
    expect(traceTools({ value, n: 1 }, { client: telemetry })).toEqual({ value, n: 1 });
    expect(spans()).toHaveLength(0);
  });

  it("rethrows sync and async errors unchanged and records them", async () => {
    const boom = new TypeError("sync boom");
    const bad = new RangeError("async boom");
    const tools = traceTools(
      { s: () => { throw boom; }, a: async () => { throw bad; } },
      { client: telemetry },
    );
    expect(() => tools.s()).toThrow(boom);
    await expect(tools.a()).rejects.toBe(bad);
    expect(spans()[0]).toMatchObject({ errorType: "TypeError", errorMessage: "sync boom" });
    expect(spans()[1]).toMatchObject({ errorType: "RangeError", errorMessage: "async boom" });
  });

  it("records an MCP isError result as a failed tool span and returns it unchanged", async () => {
    const result = { isError: true, content: [{ type: "text", text: "rate limited" }] };
    const tools = traceTools({ search: async () => result, ok: () => ({ isError: false, content: [] }) }, { client: telemetry });
    expect(await tools.search()).toBe(result);
    tools.ok();
    expect(spans()[0]).toMatchObject({ toolName: "search", errorType: "Error", errorMessage: "rate limited", output: result });
    expect(spans()[1].errorType).toBeUndefined();
  });

  it("honors captureInput and captureOutput", () => {
    const tools = traceTools({ f: (s: string) => s }, { client: telemetry, captureInput: false, captureOutput: false });
    expect(tools.f("secret")).toBe("secret");
    expect(spans()[0]).toMatchObject({ input: "[not captured]", output: "[not captured]" });
  });

  it("keeps the name, the parameter count and the own properties of a function", () => {
    const searchDocs = Object.assign(async (query: string, limit: number) => [query, limit], { description: "Searches", schema: { type: "object" } });
    const shape = (fn: any) => [fn.name, fn.length, fn.description, fn.schema];
    expect(shape(traceTools({ search: searchDocs }, { client: telemetry }).search)).toEqual(shape(searchDocs));
    expect(shape(observe(searchDocs))).toEqual(shape(searchDocs));
    expect(shape(traceAgent(searchDocs, { enabled: false }))).toEqual(shape(searchDocs));
  });

  it("works with frozen tools, an execute getter and private fields, and shows the state of the tool", async () => {
    class Store {
      #table = "orders";
      calls = 0;
      get execute() { return async (id: number) => { this.calls++; return `${this.#table} ${id}`; }; }
      get label() { return `table ${this.#table}`; }
      describe(extra: string) { return this.#table + extra; }
    }
    const store = new Store();
    const tools = traceTools({ frozen: Object.freeze({ description: "d", execute: async (x: number) => x }), store }, { client: telemetry });
    expect([await tools.frozen.execute(1), tools.frozen.description]).toEqual([1, "d"]);
    expect([await tools.store.execute(7), tools.store.label, tools.store.describe("!"), tools.store.calls]).toEqual(["orders 7", "table orders", "orders!", 1]);
    expect(tools.store).toBeInstanceOf(Store);
    expect(spans().map((step) => step.toolName)).toEqual(["frozen", "store"]);
  });

  it("returns a query builder itself, and records it when it is awaited", async () => {
    let runs = 0;
    const query = { table: "a", where(table: string) { this.table = table; return this; }, then(done: (rows: string) => unknown) { runs++; return Promise.resolve(done(`rows of ${this.table}`)); } };
    const result = traceTools({ query: () => query }, { client: telemetry }).query();
    expect([result, runs, spans().length]).toEqual([query, 0, 0]);
    expect(await result.where("b")).toBe("rows of b");
    expect([runs, spans()]).toEqual([1, [expect.objectContaining({ toolName: "query", output: "rows of b" })]]);
  });

  it("returns a promise with something added to it as it is, and records its result", async () => {
    const job = Object.assign(Promise.resolve("done"), { kill: () => "killed" });
    const result = traceTools({ run: () => job }, { client: telemetry }).run();
    expect([result.kill(), await result]).toEqual(["killed", "done"]);
    expect(spans()[0]).toMatchObject({ toolName: "run", output: "done" });
  });

  it("keeps the unhandled rejection of a promise that nobody awaits", async () => {
    const reasons: unknown[] = [];
    const onRejection = (reason: unknown) => reasons.push(reason);
    process.on("unhandledRejection", onRejection);
    void traceTools({ job: async () => { throw "lost"; } }, { client: telemetry }).job();
    await new Promise((resolve) => setTimeout(resolve, 10));
    process.off("unhandledRejection", onRejection);
    expect(reasons).toEqual(["lost"]);
  });
});
