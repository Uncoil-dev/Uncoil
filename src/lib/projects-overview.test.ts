import { describe, expect, it } from "vitest";
import { menuProjects, menuState, movedAFifth, orderProjects, parseProjectSort, projectSentence, slotStarts, stepBoxes, type OpenFailure, type ProjectNumbers } from "./projects-overview";

const now = Date.parse("2026-12-25T11:40:00Z");
const numbers = (projectId: string, extra: Partial<ProjectNumbers> = {}): ProjectNumbers => ({
  projectId, runs: 0, failed: 0, costUsd: 0, unknownCostSteps: 0, medianMs: null, slots: [], failedSlots: [], before: null,
  month: { costUsd: 0, unknownCostSteps: 0 }, model: "", last: null, onlyTests: false, ...extra,
});
const ran = (at: string, state: "failed" | "running" | "finished" = "finished") => ({ runId: "r", at, state, steps: 3, preview: "", name: "" });
const failure = (id: string, step: string, projects: OpenFailure["projects"]): OpenFailure =>
  ({ id, step, timedOut: false, runs: projects.reduce((sum, item) => sum + item.runs, 0), users: 0, lastSeen: "", projects, sample: { projectId: projects[0].projectId, runId: "r", spanId: "s" } });

describe("slotStarts", () => {
  const at = (slots: number[], i: number) => new Date(slots.at(i)!).toISOString();

  it("starts slots on the reader's own clock, also where the clock is half an hour off", () => {
    expect(at(slotStarts("24h", now, "UTC"), -1)).toBe("2026-12-25T11:00:00.000Z");
    expect(at(slotStarts("24h", now, "Asia/Kolkata"), -1)).toBe("2026-12-25T11:30:00.000Z");
    expect(at(slotStarts("30d", now, "Europe/Oslo"), -1)).toBe("2026-12-24T23:00:00.000Z");
    expect(at(slotStarts("7d", now, "Europe/Oslo"), -1)).toBe("2026-12-25T11:00:00.000Z");
  });

  it("keeps every day at midnight when the clock changes inside the range", () => {
    const days = slotStarts("30d", Date.parse("2026-11-05T12:00:00Z"), "Europe/Oslo");
    expect(days).toHaveLength(30);
    expect(at(days, 0)).toBe("2026-10-06T22:00:00.000Z");
    expect(at(days, -1)).toBe("2026-11-04T23:00:00.000Z");
  });
});

describe("projectSentence", () => {
  const broken = [failure("e1", "search_orders", [{ projectId: "a", runs: 3, since: "2026-12-25T10:00:00Z" }])];
  const note = { fixed: { step: "read_pdf" }, prompt: { at: "2026-12-25T08:00:00Z", faster: true } };
  const jumped = numbers("a", { runs: 100, model: "gpt-x", before: { ...numbers("a"), runs: 20 } });

  it("says the most urgent thing first", () => {
    expect(projectSentence(jumped, broken, "too dear", note)).toMatchObject({ kind: "fails", step: "search_orders" });
    expect(projectSentence(jumped, [], "too dear", note)).toEqual({ kind: "alert", text: "too dear" });
    expect(projectSentence(jumped, [], undefined, note)).toEqual({ kind: "fixed", step: "read_pdf" });
    expect(projectSentence(jumped, [], undefined, { prompt: note.prompt })).toMatchObject({ kind: "prompt", faster: true });
    expect(projectSentence(jumped, [])).toEqual({ kind: "volume", more: true });
    expect(projectSentence(numbers("a", { runs: 30, model: "gpt-x" }), [])).toEqual({ kind: "model", model: "gpt-x" });
    expect(projectSentence(numbers("a", { runs: 30 }), [])).toBeNull();
  });

  it("does not call a small change a change", () => {
    expect(projectSentence(numbers("a", { runs: 6, model: "m", before: { ...numbers("a"), runs: 2 } }), [])).toEqual({ kind: "model", model: "m" });
    expect([movedAFifth(12, 10, 10), movedAFifth(11, 10, 10), movedAFifth(20, 10, 4), movedAFifth(5, 0, 10), movedAFifth(null, 10, 10)]).toEqual([true, false, false, false, false]);
  });
});

describe("orderProjects", () => {
  const projects = ["zed", "Agent 10", "Agent 2", "old", "never"].map((name) => ({ _id: name, name }));
  const all = new Map([
    ["zed", numbers("zed", { runs: 5, failed: 2, costUsd: 1 })],
    ["Agent 10", numbers("Agent 10", { runs: 50, costUsd: 3 })],
    ["Agent 2", numbers("Agent 2", { runs: 90, costUsd: 2 })],
    ["old", numbers("old", { last: ran("2026-12-18T10:00:00Z") })],
    ["never", numbers("never")],
  ]);
  const names = (value: string | null, query = "") => {
    const { sort, direction } = parseProjectSort(value);
    const { active, quiet } = orderProjects(projects, all, query, sort, direction);
    return [active.map((p) => p.name), quiet.map((p) => p.name)];
  };

  it("puts failing projects first, then busy ones, and keeps quiet ones apart", () => {
    expect(names(null)).toEqual([["zed", "Agent 2", "Agent 10"], ["old", "never"]]);
    expect(names("cost")[0]).toEqual(["Agent 10", "Agent 2", "zed"]);
    expect(names("-cost")[0]).toEqual(["zed", "Agent 2", "Agent 10"]);
    expect(names("name")[0]).toEqual(["Agent 2", "Agent 10", "zed"]);
    expect(names("nonsense", " AGENT ")).toEqual([["Agent 2", "Agent 10"], []]);
  });
});

describe("the project menu", () => {
  const projects = Array.from({ length: 11 }, (_, i) => ({ _id: `p${i}`, name: `agent-${i}` }));
  const all = new Map([["p3", numbers("p3", { failed: 1 })], ["p7", numbers("p7", { failed: 9 })]]);

  it("lists by name, and moves failing projects up only when there are many", () => {
    expect(menuProjects(projects.slice(0, 10), all).failing).toEqual([]);
    expect(menuProjects(projects.slice(0, 10), all).rest).toHaveLength(10);
    const { failing, rest } = menuProjects(projects, all);
    expect(failing.map((p) => p._id)).toEqual(["p7", "p3"]);
    expect(rest).toHaveLength(9);
    expect(menuProjects(projects, all, "AGENT-7").rest).toEqual([]);
  });

  it("names a state only when there is something to say", () => {
    expect(menuState(numbers("a", { failed: 1200 }), now)?.text).toBe("1,200 failed");
    expect(menuState(numbers("a", { last: ran("2026-12-25T11:39:00Z", "running") }), now)?.text).toBe("running");
    expect(menuState(numbers("a", { last: ran("2026-12-25T11:00:00Z") }), now)).toBeNull();
    expect(menuState(numbers("a", { last: ran("2026-12-20T11:00:00Z") }), now)?.text).toBe("quiet");
    expect(menuState(numbers("a"), now)?.text).toBe("new");
    expect(menuState(undefined, now)).toBeNull();
  });
});

describe("stepBoxes", () => {
  const step = (spanId: string, toolName: string, parentSpanId = "root") => ({ spanId, parentSpanId, spanType: "tool_call", toolName, modelId: "", errorType: "", errorMessage: "", latencyMs: 100 });
  const root = { ...step("root", "agent", ""), spanType: "agent" };

  it("ends at the failing step, then shows what a good run did next", () => {
    const boxes = stepBoxes([root, step("1", "plan"), step("2", "look"), step("3", "look"), step("4", "search")], "4", [root, step("a", "plan"), step("b", "search"), step("c", "reply"), step("d", "reply")]);
    expect(boxes.map((box) => [box.name, box.state, box.times])).toEqual([["plan", "ran", 1], ["look", "ran", 2], ["search", "failed", 1], ["reply", "never", 1]]);
  });

  it("says nothing never ran when the run went on after the failure, and keeps the failure in a long run", () => {
    const many = Array.from({ length: 20 }, (_, i) => step(`${i}`, `tool-${i}`));
    const boxes = stepBoxes(many, "12", [step("x", "tool-12"), step("y", "other")]);
    expect(boxes).toHaveLength(6);
    expect(boxes.map((box) => box.state)).toEqual(["ran", "ran", "failed", "ran", "ran", "ran"]);
    expect(stepBoxes(many, "gone")).toEqual([]);
  });
});
