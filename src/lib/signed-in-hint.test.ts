import { describe, expect, it } from "vitest";
import { readSignedInRegion } from "./signed-in-hint";

describe("readSignedInRegion", () => {
  it("reads only an offered region from the hint cookie", () => {
    expect(readSignedInRegion("a=1; uncoil_signed_in=eu; b=2")).toBe("eu");
    expect(readSignedInRegion("uncoil_signed_in=us")).toBeNull();
    expect(readSignedInRegion("uncoil_signed_in=<script>")).toBeNull();
    expect(readSignedInRegion("uncoil_region=eu")).toBeNull();
  });
});
