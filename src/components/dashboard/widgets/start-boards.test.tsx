import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { WIDGETS } from "@/lib/widget-utils";
import { STARTER_BOARDS, StartScreen } from "./start-boards";

describe("StartScreen", () => {
  it("only offers widgets that exist and renders each starter board", () => {
    const ids = new Set(WIDGETS.map((widget) => widget.id));
    for (const board of STARTER_BOARDS) for (const id of board.widgets) expect(ids.has(id)).toBe(true);
    const html = renderToStaticMarkup(<StartScreen name="" onName={() => {}} onSubmit={() => {}} onPick={() => {}} busy={false} />);
    expect(html).toContain("Your own control room");
    for (const board of STARTER_BOARDS) expect(html).toContain(board.name);
    expect(html).toContain("Traces over time");
  });
});
