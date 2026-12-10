// @vitest-environment node
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { iconFor } from "../chrome/page-icons";
import { ErrorPage, NotFoundPage, STEPS, WAYS_ON } from "./status-page";

describe("page not found", () => {
  const html = renderToStaticMarkup(createElement(NotFoundPage));

  it("offers every way on, each with a picture of its own", () => {
    for (const way of WAYS_ON) expect(html, way.title).toContain(`href="${way.href}"`);
    const drawn = WAYS_ON.map((way) => iconFor(way.icon[0], way.icon[1]).join("\n"));
    expect(new Set(drawn).size).toBe(WAYS_ON.length);
  });

  it("says the load stopped at finding the route", () => {
    expect(html).toContain(`stopped at step 2 of ${STEPS.length}: route.`);
    expect(html.match(/<h1/g)).toHaveLength(1);
  });

  it("records what came back for the missed address", () => {
    expect(html).toContain("404 · no page at this address");
  });
});

describe("error page", () => {
  it("shows the crash reference and puts it in the mail subject", () => {
    const html = renderToStaticMarkup(createElement(ErrorPage, { reference: "3f9a21c7", onRetry: () => {} }));
    expect(html).toContain("ref 3f9a21c7");
    expect(html).toContain("subject=Error%20on%20uncoil.dev%20(ref%203f9a21c7)");
    expect(html).toContain(`stopped at step 4 of ${STEPS.length}: render.`);
    expect(html).toMatch(/500 · logged<\/span><span>ref 3f9a21c7/);
  });

  it("leaves the reference out when the crash has none", () => {
    const html = renderToStaticMarkup(createElement(ErrorPage, { onRetry: () => {} }));
    expect(html).not.toMatch(/ref\s/);
    expect(html).toContain('href="/status"');
    expect(html.match(/Try again/g)).toHaveLength(2);
  });
});
