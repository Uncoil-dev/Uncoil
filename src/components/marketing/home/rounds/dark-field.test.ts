import { describe, expect, it } from "vitest";
import { pickLook } from "./dark-field";

describe("pickLook", () => {
  it("defaults to the log rain", () => {
    expect(pickLook("")).toBe("rain");
    expect(pickLook("?dark=nope")).toBe("rain");
  });
  it("reads each look from the address", () => {
    for (const look of ["rain", "grid", "pixels", "scan"]) expect(pickLook(`?dark=${look}`)).toBe(look);
  });
});
