import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { findUnhappySignals } from "@/lib/unhappy-user";
import { Timeline, Transcript } from "./session-reader";
import type { Run } from "./use-group-detail";

const run = (runId: string, input: string): Run => ({
  runId, traceName: "chat", startedAt: "2026-01-01T10:00:00Z", durationMs: 900, spanCount: 2, errorCount: 0,
  totalCostUsd: 0.01, modelId: "m", inputPreview: JSON.stringify(input), outputPreview: JSON.stringify("ok"),
});

describe("Transcript", () => {
  it("says in plain words which turns show an unhappy user", () => {
    const inputs = ["Where is my invoice", "That's wrong, let me talk to a person"];
    const runs = [run("a", inputs[0]), run("b", inputs[1])];
    const html = renderToStaticMarkup(
      <Transcript tracingBase="/t" runs={runs} unhappy={findUnhappySignals(inputs)} />,
    );
    expect(html).toContain("Said it was wrong");
    expect(html).toContain("Asked for a person");
    expect(html.match(/Said it was wrong/g)).toHaveLength(1);
  });

  it("shows each turn as a user bubble then an agent bubble with its cost and a running total", () => {
    const html = renderToStaticMarkup(<Transcript tracingBase="/t" runs={[run("a", "question 1"), run("b", "question 2")]} unhappy={findUnhappySignals(["question 1", "question 2"])} />);
    expect(html.indexOf("question 1")).toBeLessThan(html.indexOf("ok"));
    expect(html.match(/data-bubble="user"/g)).toHaveLength(2);
    expect(html).toContain("$0.0100<");
    expect(html).toContain("$0.0200 so far");
  });

  it("marks a failed run without an answer inside the agent bubble", () => {
    const failed = { ...run("a", "hi"), errorCount: 1, outputPreview: "" };
    const html = renderToStaticMarkup(<Transcript tracingBase="/t" runs={[failed]} unhappy={findUnhappySignals(["hi"])} />);
    expect(html).toContain("This run failed before it gave an answer.");
    expect(html).toContain("1 error");
  });

  it("does not mark a run that finished through a retry as failed", () => {
    const recovered = { ...run("a", "hi"), errorCount: 2, recovered: 1 };
    const html = renderToStaticMarkup(<Transcript tracingBase="/t" runs={[recovered]} unhappy={findUnhappySignals(["hi"])} />);
    expect(html).not.toContain("2 errors");
    expect(html).not.toContain("failed before");
    expect(renderToStaticMarkup(<Timeline runs={[recovered, { ...run("b", "x"), startedAt: "2026-01-01T10:02:00Z" }]} />)).not.toContain("failed");
  });
});

it("scales a session with integer durations serialized as strings", () => {
  const rows = [run("a", "one"), { ...run("b", "two"), startedAt: "2026-01-01T10:01:19Z", durationMs: "80" }];
  const html = renderToStaticMarkup(<Timeline runs={rows} />);
  expect(html).toContain("1m 19s");
  expect(html).not.toContain("NaN");
});

it("uses terminal failures for the session drilldown and preserves the encoded session", async () => {
  const { SessionReader } = await import("./session-reader");
  const { vi } = await import("vitest");
  const hooks = await import("./use-group-detail");
  const spy = vi.spyOn(hooks, "useGroupDetail").mockReturnValue({
    detail: null, runs: [], runRows: [], error: null, retry: () => {}, loaded: true,
    row: { id: "s", runs: 5, failedRuns: 2, spanCount: 5, inputTokens: 0, outputTokens: 0, totalCostUsd: 0, spanSeconds: 0, firstSeenAt: "", lastSeenAt: "", environment: "", topModel: "", others: 0, other: "", labels: [] },
  } as never);
  try {
    const html = renderToStaticMarkup(<SessionReader view={{ projectId: "p", basePath: "/p", clock: 0, selectIndex: () => {}, update: () => {} } as never} id="s /'1" />);
    const link = [...html.matchAll(/<a [^>]*href="([^"]*)"[^>]*>Only failed runs<\/a>/g)][0]?.[1];
    expect(link).toBeDefined();
    const params = new URLSearchParams(link!.split("?")[1].replaceAll("&amp;", "&").replaceAll("&#x27;", String.fromCharCode(39)));
    expect(params.get("failedOnly")).toBe("1");
    expect(params.get("sessionId")).toBe(encodeURIComponent("s /'1"));
    expect(params.get("range")).toBe("90d");
    expect(params.has("status")).toBe(false);
  } finally { spy.mockRestore(); }
});
