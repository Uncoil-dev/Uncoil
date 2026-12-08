import { describe, expect, it } from "vitest";
import { pickLook } from "./dark-field";

describe("pickLook", () => {
  it("defaults to the blinking pixels", () => {
    expect(pickLook("")).toBe("pixels");
    expect(pickLook("?dark=nope")).toBe("pixels");
  });
  it("reads each look from the address", () => {
    for (const look of ["grid", "pixels", "scan"]) expect(pickLook(`?dark=${look}`)).toBe(look);
  });
});
