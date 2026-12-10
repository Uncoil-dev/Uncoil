import { describe, expect, it } from "vitest";
import { readSignedInRegion, takeSignOutHandoff } from "./signed-in-hint";

describe("readSignedInRegion", () => {
  it("reads only an offered region from the hint cookie", () => {
    expect(readSignedInRegion("a=1; uncoil_signed_in=eu; b=2")).toBe("eu");
    expect(readSignedInRegion("uncoil_signed_in=us")).toBeNull();
    expect(readSignedInRegion("uncoil_signed_in=<script>")).toBeNull();
    expect(readSignedInRegion("uncoil_region=eu")).toBeNull();
  });
});

describe("takeSignOutHandoff", () => {
  it("signs out without asking only when the link's code matches the code the site left", () => {
    expect(takeSignOutHandoff("c0de", "a=1; uncoil_sign_out=c0de")).toBe(true);
    expect(takeSignOutHandoff("guess", "uncoil_sign_out=c0de")).toBe(false);
    expect(takeSignOutHandoff("", "uncoil_sign_out=")).toBe(false);
    expect(takeSignOutHandoff("c0de", "uncoil_signed_in=eu")).toBe(false);
  });
});
