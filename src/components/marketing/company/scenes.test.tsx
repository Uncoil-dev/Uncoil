import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
vi.mock("next/image", () => ({ default: () => null }));

import { PageHeader } from "../page-header";
import { Eyebrow } from "./blocks";
import { SpanPath, hops } from "./span-path";
import { dataLocations } from "@/lib/data-locations";
import { AboutScene, MailboxScene, SignpostScene } from "./scenes";

const render = (el: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(el);

describe("company page scenes", () => {
  it("labels every part of each scene", () => {
    const about = render(createElement(AboutScene));
    for (const l of ["Builder&#x27;s desk", "on GitHub", "TypeScript SDK", "on npm", "Python SDK", "on PyPI"]) expect(about).toContain(l);
    const posts = render(createElement(SignpostScene));
    for (const l of [">Price<", ">Support<", ">Your data<", ">Leaving<"]) expect(posts).toContain(l);
    const mail = render(createElement(MailboxScene));
    for (const l of ["Mailbox", "Fit call", "Enterprise", "Security"]) expect(mail).toContain(l);
  });

  it("renders the scene beside the text only when one is given", () => {
    expect(render(<PageHeader eyebrow="E" title="T" />)).not.toContain("data-page-scene");
    expect(render(<PageHeader eyebrow="E" title="T" scene={<MailboxScene />} />)).toContain("data-page-scene");
  });

  it("keeps small eyebrow labels at 70% opacity or higher for AA contrast", () => {
    expect(render(<Eyebrow>Light</Eyebrow>)).toContain("text-white/70");
    expect(render(<Eyebrow dark={false}>Dark</Eyebrow>)).toContain("text-black/70");
  });
});

describe("security span path", () => {
  it("names the one hop outside the EU and renders every hop", () => {
    expect(hops.filter((h) => h.where === "US").map((h) => h.name)).toEqual(["Queue"]);
    const html = render(<SpanPath />);
    for (const h of hops) expect(html).toContain(h.name);
  });

  it("points every hop at places the data list really has, the queue at the one outside the EU", () => {
    const places = new Map(dataLocations.map((d) => [d.what, d.eu]));
    for (const h of hops) for (const s of h.stores) expect(places.has(s)).toBe(true);
    expect(hops.find((h) => h.name === "Queue")!.stores.map((s) => places.get(s))).toEqual(["no"]);
  });
});
