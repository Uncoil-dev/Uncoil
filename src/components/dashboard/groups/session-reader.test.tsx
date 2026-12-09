import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { findUnhappySignals } from "@/lib/unhappy-user";
import { Transcript } from "./session-reader";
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
});
