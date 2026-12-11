import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { WhatsNewView } from "./whats-new";

const items = Array.from({ length: 7 }, (_, i) => ({ lead: `Change ${i}`, kind: "Feature", area: "Tracing" }));
const render = (list: typeof items | null, seen: string | null) =>
  renderToStaticMarkup(createElement(WhatsNewView, { items: list, seen }));

describe("WhatsNewView", () => {
  it("shows the five newest and counts the ones newer than the last one seen", () => {
    const html = render(items, "Change 2");
    expect(html).toContain("Change 4");
    expect(html).not.toContain("Change 5");
    expect(html).toContain("2 new");
  });

  it("counts everything as new before anything was seen", () => {
    expect(render(items, null)).toContain("7 new");
  });

  it("says so when the changelog is empty and stays blank while loading", () => {
    expect(render([], null)).toContain("Nothing new yet");
    expect(render(null, null)).toContain("aria-busy");
  });
});
