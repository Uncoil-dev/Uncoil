import { describe, expect, it } from "vitest";
import { errorMessage } from "./evaluation-engine-dashboard";

describe("errorMessage", () => {
  it("shows the error's own message when it has one", () => {
    expect(errorMessage(new Error("Monitor not found"), "Monitor could not be updated.")).toBe("Monitor not found");
  });

  it("falls back for thrown values that are not errors or have no message", () => {
    expect(errorMessage("offline", "Monitor could not be updated.")).toBe("Monitor could not be updated.");
    expect(errorMessage(new Error(""), "Monitor could not be updated.")).toBe("Monitor could not be updated.");
  });
});
