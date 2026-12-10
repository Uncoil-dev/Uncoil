import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { EmailSetupCard } from "./email-setup-card";

describe("EmailSetupCard", () => {
  it("offers the email button on phones only", () => {
    const html = renderToStaticMarkup(createElement(EmailSetupCard, { projectId: "p1", lang: "python" }));
    expect(html).toContain("Email me the setup");
    expect(html).toMatch(/class="[^"]*\bmd:hidden\b/);
  });
});
