import { describe, expect, it } from "vitest";
import { linkBeat } from "./cli-link-scene";

describe("linkBeat", () => {
  it("sends the code only once a project is picked, and rests lit under reduced motion", () => {
    expect(linkBeat(1, false, false)).toEqual({ code: null, key: null, project: false, terminal: false });
    expect(linkBeat(1, false, true).code).toBeGreaterThan(0);
    expect(linkBeat(0, true, true)).toMatchObject({ project: true, terminal: true });
  });
});
