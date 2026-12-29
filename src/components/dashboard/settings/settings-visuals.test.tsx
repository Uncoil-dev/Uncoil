// @vitest-environment node
// Pictures use next/image, which needs plain Node server rendering here.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { HistoryLine, LimitSquares, RunCosts, Seats, historyAt } from "./settings-visuals";

const LIT = /bg-\[#E6E9EE\]/g, NEAR = /bg-\[#F4D44D\]/g, SPARE = /repeating-linear-gradient/g;
const hits = (html: string, what: RegExp) => html.match(what)?.length ?? 0;
const squares = (used: number, limit: number, included?: number) => renderToStaticMarkup(<LimitSquares used={used} limit={limit} included={included} unit="spans" />);

describe("limit squares", () => {
  it("lights none for a new account, and one for the first thing used", () => {
    expect(hits(squares(0, 50_000), LIT)).toBe(0);
    expect(hits(squares(1, 50_000), LIT)).toBe(1);
  });

  it("draws one square for each when the limit is small", () => {
    const html = squares(19, 50);
    expect(hits(html, /aspect-square/g)).toBe(50);
    expect(hits(html, LIT)).toBe(19);
    expect(html).toContain("One square is one of your 50.");
  });

  it("turns yellow at 80% and never lights more squares than there are", () => {
    expect(hits(squares(39_999, 50_000), NEAR)).toBe(0);
    expect(hits(squares(40_000, 50_000), NEAR)).toBe(80);
    expect(hits(squares(90_000, 50_000), NEAR)).toBe(100);
  });

  it("stripes only the room past the plan", () => {
    expect(hits(squares(0, 1_100_000, 1_000_000), SPARE)).toBe(9);
    expect(squares(0, 50_000)).not.toContain("Striped");
  });
});

describe("run costs", () => {
  it("counts the runs a cap would have stopped", () => {
    expect(renderToStaticMarkup(<RunCosts costs={[0.1, 0.25, 0.4]} cap={0.25} />)).toContain("2 reached this cap.");
    expect(renderToStaticMarkup(<RunCosts costs={[0.1]} cap={1} />)).toContain("None reached this cap.");
    expect(renderToStaticMarkup(<RunCosts costs={[0.1]} cap={null} />)).not.toContain("cap.");
  });

  it("says there are no runs yet, and copes with runs that cost nothing", () => {
    expect(renderToStaticMarkup(<RunCosts costs={[]} cap={null} />)).toContain("No runs yet.");
    expect(renderToStaticMarkup(<RunCosts costs={[0, 0]} cap={null} />)).not.toContain("NaN");
  });
});

it("history runs from today to the longest one, and an empty number stays on the line", () => {
  expect(historyAt(0, 30)).toBe(0);
  expect(historyAt(30, 30)).toBe(100);
  expect(historyAt(400, 30)).toBe(100);
  const html = renderToStaticMarkup(<HistoryLine rows={[{ name: "Traces", days: 1 }, { name: "Experiments", days: null }]} planDays={30} />);
  expect(html).toContain("Traces: 1 day. Experiments: kept for good");
  expect(html).toContain("1 day<");
});

it("seats count people and open invitations, and say when there is no limit", () => {
  const people = [{ id: "a", name: "Ada" }, { id: "b", name: "Bo" }];
  expect(renderToStaticMarkup(<Seats people={people} invited={1} limit={10} />)).toContain("2 people, 1 invited, 7 seats free");
  expect(renderToStaticMarkup(<Seats people={people} invited={0} limit={null} />)).toContain("no limit");
  expect(renderToStaticMarkup(<Seats people={people} invited={0} limit={1} />)).toContain("0 seats free");
});
