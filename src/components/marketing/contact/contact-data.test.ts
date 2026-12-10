import { describe, expect, it } from "vitest";
import { BRING, FIT_CALL_BODY, FIT_CALL_HREF, ROUTES } from "./contact-data";

describe("contact data", () => {
  it("opens the fit call email with its subject and template filled in", () => {
    const url = new URL(FIT_CALL_HREF);
    expect(url.pathname).toBe("hello@uncoil.dev");
    expect(url.searchParams.get("subject")).toBe("Agent Failure Fit Call");
    expect(url.searchParams.get("body")).toBe(FIT_CALL_BODY);
  });

  it("lists one featured route and mails each address its card shows", () => {
    expect(ROUTES.filter((r) => r.featured)).toHaveLength(1);
    for (const r of ROUTES) expect(r.href.startsWith(`mailto:${r.to}?subject=`)).toBe(true);
    expect(BRING).toHaveLength(4);
  });

  it("ties each thing to bring to a line the fit call email really asks for", () => {
    const lines = FIT_CALL_BODY.split("\n");
    for (const [, , line] of BRING) expect(lines).toContain(line);
  });
});
