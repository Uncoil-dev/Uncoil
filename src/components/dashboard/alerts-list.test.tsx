import { describe, expect, it } from "vitest";
import { runAlertAction } from "./alerts-list";

describe("runAlertAction", () => {
  it("returns no error when the change goes through", async () => {
    await expect(runAlertAction(async () => undefined, "Could not resolve the alert.")).resolves.toBeNull();
  });

  it("turns a rejected change into a message instead of an unhandled rejection", async () => {
    const failing = () => Promise.reject(new Error("network down"));
    await expect(runAlertAction(failing, "Could not resolve the alert.")).resolves.toBe(
      "Could not resolve the alert. Check your connection and try again.",
    );
  });
});
