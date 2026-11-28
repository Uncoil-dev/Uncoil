// @vitest-environment node
import * as flow from "@xyflow/react";
import { describe, expect, it } from "vitest";

describe("trace map library", () => {
  it("exposes the viewport store the trace map reads zoom and width from", () => {
    expect(typeof flow.useViewportStore).toBe("function");
    expect(typeof flow.ReactFlow).toBe("object");
  });
});
