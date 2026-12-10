// @vitest-environment node
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { TopicsEmpty } from "./topics-empty";

describe("TopicsEmpty", () => {
  it("offers the wider range and a Tracing link, with the sample marked as not real", () => {
    const html = renderToStaticMarkup(createElement(TopicsEmpty, { widened: false, onWiden: () => {}, tracingHref: "/dashboard/p1/tracing?range=24h" }));
    expect(html).toContain("No topics yet");
    expect(html).toContain("Show last 30 days");
    expect(html).toContain('href="/dashboard/p1/tracing?range=24h"');
    expect(html).toContain("Sample · not your data");
  });

  it("drops the widen button once the range is already 30 days", () => {
    const html = renderToStaticMarkup(createElement(TopicsEmpty, { widened: true, onWiden: () => {}, tracingHref: "/t" }));
    expect(html).not.toContain("Show last 30 days");
    expect(html).toContain("Open Tracing");
  });
});
