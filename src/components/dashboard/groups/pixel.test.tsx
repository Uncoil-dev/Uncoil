import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { RunCells } from "./pixel";

const red = (html: string) => [...html.matchAll(/bg-\[#(FF6B6B|f4d44d)\]/g)].map((m) => (m[1] === "FF6B6B" ? "x" : ".")).join("");

describe("RunCells", () => {
  it("puts each failed run where it happened", () => {
    expect(red(renderToStaticMarkup(<RunCells runs={6} failed={2} order={[false, true, false, false, true, false]} />))).toBe(".x..x.");
  });

  it("keeps the position when runs share a cell", () => {
    const order = Array.from({ length: 8 }, (_, index) => index === 1);
    expect(red(renderToStaticMarkup(<RunCells runs={8} failed={1} max={4} order={order} />))).toBe("x...");
  });
});
