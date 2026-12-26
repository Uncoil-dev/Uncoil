import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import ReactMarkdown from "react-markdown";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DocsCode, docsSections } from "./docs-viewer";

describe("docsSections", () => {
  it("links the quickstart to the project's tracing page and includes the key step", () => {
    const quickstart = docsSections("p1").quickstart.content;
    // The setup code marks the tools too: the agent alone would arrive without them.
    expect(quickstart).toContain('@uncoil.observe(type="tool")');
    expect(quickstart).toContain('{ type: "tool" }');
    expect(quickstart).toContain("(/dashboard/p1/tracing)");
    expect(quickstart).not.toContain("(/dashboard/runs)");
    expect(quickstart).toContain("UNCOIL_API_KEY");
  });

  it("documents llm_call and tool_call as functions with the SDK's argument names", () => {
    const python = docsSections("p1").sdk_python.content;
    expect(python).not.toContain("@llm_call");
    expect(python).not.toContain("@tool_call");
    expect(python).toContain("model_id=");
    expect(python).toContain("tool_name=");
    expect(python).not.toMatch(/`metadata`: \(Optional\) Dict/);
  });

  it("does not point to a settings section that does not exist", () => {
    expect(docsSections("p1").observability.content).not.toContain("Privacy & Retention");
  });

  it("only links to dashboard pages that exist", () => {
    const routes = path.join(process.cwd(), "src/app/(frontend)/dashboard/[projectId]");
    const links = Object.values(docsSections("p1")).flatMap((doc) =>
      [...doc.content.matchAll(/\]\((\/dashboard\/p1\/[^)#?]+)/g)].map((m) => m[1]),
    );
    expect(links.length).toBeGreaterThan(0);
    for (const link of links) {
      expect(existsSync(path.join(routes, link.split("/")[3])), link).toBe(true);
    }
  });

  it("encodes the project id inside link paths", () => {
    expect(docsSections("a b/c").quickstart.content).toContain("(/dashboard/a%20b%2Fc/tracing)");
  });

  it("renders a fenced block without a language as a code block, not inline code", () => {
    const render = (md: string) =>
      renderToStaticMarkup(createElement(ReactMarkdown, { components: { code: DocsCode } }, md));
    expect(render("```\nUNCOIL_API_KEY=x\n```")).toContain("<pre");
    expect(render("Set `UNCOIL_API_KEY` first.")).not.toContain("<pre");
  });

  it("links every section to a public docs page that exists", () => {
    const pages = path.join(process.cwd(), "content/docs");
    for (const [id, doc] of Object.entries(docsSections("p1"))) {
      const slugs = [...doc.content.matchAll(/\]\(https:\/\/www\.uncoil\.dev\/docs\/([\w-]+)\)/g)].map((m) => m[1]);
      expect(slugs.length, id).toBeGreaterThan(0);
      for (const slug of slugs) {
        expect(existsSync(path.join(pages, `${slug}.mdoc`)), slug).toBe(true);
      }
    }
  });
});
