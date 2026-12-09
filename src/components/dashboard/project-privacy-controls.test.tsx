// @vitest-environment node
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { redactString } from "@/lib/redaction";
import { RedactionRuleTable, RULE_ROWS, toggleRule } from "./project-privacy-controls";

describe("privacy rule rows", () => {
  it("shows the exact token the server stores for each example", () => {
    for (const row of RULE_ROWS) expect(redactString(row.example, [row.rule])).toBe(row.stored);
  });

  it("toggles one rule on and off without disturbing the others", () => {
    expect(toggleRule(["email", "ssn"], "email")).toEqual(["ssn"]);
    expect(toggleRule(["ssn"], "email")).toEqual(["email", "ssn"]);
  });

  it("marks selected rules as on switches and shows kept as is for the rest", () => {
    const html = renderToStaticMarkup(createElement(RedactionRuleTable, { enabled: true, rules: ["email"], onChange: () => {} }));
    expect(html.match(/aria-checked="true"/g)).toHaveLength(1);
    expect(html.match(/aria-checked="false"/g)).toHaveLength(RULE_ROWS.length - 1);
    expect(html).toContain("[REDACTED_EMAIL]");
    expect(html).not.toContain("[REDACTED_PHONE]");
    expect(html).toContain("kept as is");
  });

  it("shows every rule off and locks the switches when hiding is disabled", () => {
    const html = renderToStaticMarkup(createElement(RedactionRuleTable, { enabled: false, rules: ["email", "phone"], onChange: () => {} }));
    expect(html).not.toContain('aria-checked="true"');
    expect(html.match(/disabled=""/g)).toHaveLength(RULE_ROWS.length);
  });
});
