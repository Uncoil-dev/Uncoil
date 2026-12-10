// @vitest-environment node
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LegalDocument } from "./legal-document";

const base = {
  current: "/terms",
  title: "The rules.",
  description: "Ground rules.",
  updated: "16 May 2026",
  summary: "Short version.",
  highlights: [
    { icon: "check", label: "Use", title: "Observe.", body: "Within your plan." },
    { icon: "wrench", label: "Notices", title: "Keep them.", body: "Do not remove notices." },
    { icon: "sheet", label: "As is", title: "As it is.", body: "No implied warranties." },
  ],
  sections: [
    { id: "acceptance", title: "Acceptance", body: "By using Uncoil, you agree to these terms.", bullets: ["First duty.", "Second duty."] },
    { id: "law", title: "Governing law", body: "These terms are governed by applicable law." },
  ],
} as const;

const render = (props: object = {}) => renderToStaticMarkup(createElement(LegalDocument, { ...base, ...props }));

describe("LegalDocument", () => {
  it("marks the document being read and links the other two", () => {
    const html = render();
    expect(html).toMatch(/<a[^>]*aria-current="page"[^>]*href="\/terms"|<a[^>]*href="\/terms"[^>]*aria-current="page"/);
    expect(html).toContain("Reading now");
    for (const href of ["/privacy", "/cookie-policy"]) expect(html).not.toMatch(new RegExp(`aria-current="page"[^>]*href="${href}"|href="${href}"[^>]*aria-current="page"`));
    expect(html.match(/href="\/privacy"/g)?.length).toBeGreaterThanOrEqual(2);
  });

  it("prints every clause and bullet word for word, each under its own anchor", () => {
    const html = render();
    for (const section of base.sections) {
      expect(html).toContain(`id="${section.id}"`);
      expect(html).toContain(section.body);
    }
    expect(html).toContain("First duty.");
    expect(html).toContain("Second duty.");
  });

  it("names every key point and shows the date and reading time up top", () => {
    const html = render();
    for (const h of base.highlights) expect(html).toContain(`>${h.label}<`);
    expect(html).toContain("16 May 2026");
    expect(html).toContain("2 sections · 1 min read");
  });

  it("draws the data diagram only when the page has one", () => {
    const stops = [{ icon: "code", label: "Stop 1 of 1", title: "Your app", body: "Spans leave the app." }];
    expect(render()).not.toContain('id="data-flow"');
    const html = render({ flow: { title: "Where a span goes.", stops } });
    expect(html).toContain('id="data-flow"');
    expect(html).toContain("Spans leave the app.");
  });

  it("never skips a heading level, so the key points sit under their own section heading", () => {
    const levels = [...render().matchAll(/<h([1-6])/g)].map((m) => Number(m[1]));
    levels.forEach((level, i) => expect(level - (levels[i - 1] ?? 0), `h${level} at ${i}`).toBeLessThanOrEqual(1));
  });

  it("offers the contact only when the page has one", () => {
    expect(render()).not.toContain("mailto:");
    expect(render({ contact: { label: "Questions", title: "Ask us.", href: "mailto:privacy@uncoil.dev", action: "Email" } })).toContain('href="mailto:privacy@uncoil.dev"');
  });
});
