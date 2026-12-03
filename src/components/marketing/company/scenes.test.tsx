import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
vi.mock("next/image", () => ({ default: () => null }));

import { PageHeader } from "../page-header";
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
    const props = { eyebrow: "E", title: "T" };
    expect(render(createElement(PageHeader, props))).not.toContain("data-page-scene");
    const withScene = render(createElement(PageHeader, { ...props, scene: createElement(MailboxScene) }));
    expect(withScene).toContain("data-page-scene");
  });
});
