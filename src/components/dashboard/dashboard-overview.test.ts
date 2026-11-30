import { describe, expect, it } from "vitest";
import { REVIEW_SAVE_FAILED, saveReview } from "./dashboard-overview";

describe("saveReview", () => {
  it("returns no message when the review is saved", async () => {
    await expect(saveReview(async () => "annotation_1")).resolves.toBeNull();
  });

  it("returns a message instead of throwing when the save is refused", async () => {
    await expect(saveReview(async () => { throw new Error("Not authorized"); })).resolves.toBe(REVIEW_SAVE_FAILED);
  });
});
