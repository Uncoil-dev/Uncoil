import { afterEach, describe, expect, it, vi } from "vitest";
import { COPY_FAILED_LABEL, copyFeedbackLabel } from "./copy-feedback";

describe("copyFeedbackLabel", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("returns the success label when the clipboard accepts the text", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    expect(await copyFeedbackLabel("abc", "Link copied")).toBe("Link copied");
    expect(writeText).toHaveBeenCalledWith("abc");
  });

  it("returns the failure label when the clipboard rejects or is missing", async () => {
    vi.stubGlobal("navigator", { clipboard: { writeText: vi.fn().mockRejectedValue(new Error("blocked")) } });
    expect(await copyFeedbackLabel("abc", "Link copied")).toBe(COPY_FAILED_LABEL);
    vi.stubGlobal("navigator", {});
    expect(await copyFeedbackLabel("abc", "Link copied")).toBe(COPY_FAILED_LABEL);
  });
});
