// @vitest-environment node
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { integrationPages } from "@/lib/seo-pages";
import IntegrationPage from "./page";

describe("integration page", () => {
  it("links to troubleshooting from every integration page", async () => {
    for (const { slug } of integrationPages) {
      const html = renderToStaticMarkup(await IntegrationPage({ params: Promise.resolve({ slug }) }));
      expect(html, slug).toContain('href="/docs/troubleshooting"');
    }
  });
});
