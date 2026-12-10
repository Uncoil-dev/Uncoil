import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LeadsTable, type AdminLead } from "./admin-leads";

const lead: AdminLead = { id: "1", name: "Ada", email: "ada@acme.dev", company: "Acme", intent: "contact", message: "Our agent loops\non refunds", status: "new", source: "/pricing", emailStatus: "failed", createdAt: Date.now() };

describe("admin leads table", () => {
  it("shows who wrote, a reply link, the full message and a failed inbox email", () => {
    const html = renderToStaticMarkup(createElement(LeadsTable, { leads: [lead], q: "" }));
    expect(html).toContain('href="mailto:ada@acme.dev"');
    expect(html).toContain("Our agent loops\non refunds");
    expect(html).toContain("not emailed");
    expect(html).toContain("/pricing");
  });

  it("finds a lead by words in its message", () => {
    const html = renderToStaticMarkup(createElement(LeadsTable, { leads: [lead, { ...lead, id: "2", name: "Bob", message: "pricing question" }], q: "refunds" }));
    expect(html).toContain("Ada");
    expect(html).not.toContain("Bob");
  });
});
