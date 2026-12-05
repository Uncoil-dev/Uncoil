import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MessageMarkdown, parseMarkdown } from "./message-markdown";

describe("message markdown", () => {
  it("renders code fences, lists and bold without interpreting HTML from the message", () => {
    const text = "Use **retry** now:\n\n- one\n- two\n\n```js\nconst a = \"<b>x</b>\";\n```\n<img src=x onerror=alert(1)> [link](javascript:alert(1))";
    const html = renderToStaticMarkup(createElement(MessageMarkdown, { text }));
    expect(html).toContain("<strong");
    expect(html.match(/<li/g)).toHaveLength(2);
    expect(html).toContain("&lt;b&gt;x&lt;/b&gt;");
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
    expect(html).not.toMatch(/<img|<a |<b>/);
  });

  it("keeps an unclosed fence as code and separates bullet from numbered lists", () => {
    expect(parseMarkdown("```\nopen")).toEqual([{ type: "code", text: "open", lang: "" }]);
    expect(parseMarkdown("- a\n1. b").map((block) => block.type === "list" && block.ordered)).toEqual([false, true]);
  });
});
