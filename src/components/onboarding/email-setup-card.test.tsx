import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { EmailSetupCard } from "./email-setup-card";

describe("EmailSetupCard", () => {
  it("offers the email button only where the page has one column", () => {
    const html = renderToStaticMarkup(createElement(EmailSetupCard, { projectId: "p1" }));
    expect(html).toContain("Email me the setup");
    expect(html).toMatch(/class="[^"]*@min-\[940px\]:hidden/);
  });
});
