import { describe, expect, it } from "vitest";
import { pickLook } from "./dark-field";

describe("pickLook", () => {
  it("defaults to the pixel fade", () => {
    expect(pickLook("")).toBe("fade");
    expect(pickLook("?dark=nope")).toBe("fade");
  });
  it("reads each look from the address", () => {
    for (const look of ["fade", "fadetrace", "grid", "pixels", "scan"]) expect(pickLook(`?dark=${look}`)).toBe(look);
  });
});
