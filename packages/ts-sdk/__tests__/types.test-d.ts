import { expectTypeOf, test } from "vitest";
import type { FeedbackOptions, ScoreOptions, UncoilClient } from "../src/index";

test("feedback and score options can be named in wrappers", () => {
  expectTypeOf<Parameters<UncoilClient["feedback"]>[2]>().toEqualTypeOf<FeedbackOptions | undefined>();
  expectTypeOf<Parameters<UncoilClient["score"]>[3]>().toEqualTypeOf<ScoreOptions | undefined>();
  expectTypeOf<FeedbackOptions["kind"]>().toEqualTypeOf<"thumb" | "star" | "text" | undefined>();
});
