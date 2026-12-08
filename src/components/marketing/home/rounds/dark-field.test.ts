import { describe, expect, it } from "vitest";
import { pickLook } from "./dark-field";

describe("pickLook", () => {
  it("defaults to the pixel fade with trace paths", () => {
    expect(pickLook("")).toBe("fadetrace");
    expect(pickLook("?dark=nope")).toBe("fadetrace");
  });
  it("reads each look from the address", () => {
    for (const look of ["fadetrace", "grid", "pixels", "scan"]) expect(pickLook(`?dark=${look}`)).toBe(look);
  });
});
