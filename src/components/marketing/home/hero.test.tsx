// @vitest-environment node
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { plans } from "@/lib/pricing-plans";
import { Hero } from "./hero";

test("the hero says the free plan needs no card, right under Start free, using the real free limit", () => {
  const html = renderToStaticMarkup(createElement(Hero));
  const free = plans.find((p) => p.id === "free")!;
  const line = `Free for ${free.spanLimit.toLocaleString("en-US")} spans a month. No card.`;
  expect(html).toContain(line);
  expect(html.indexOf(line)).toBeGreaterThan(html.indexOf("Start free"));
});
