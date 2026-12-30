import { describe, expect, it } from "vitest";
import { BRING, FAILURE_MAIL_BODY, FAILURE_MAIL_HREF, IN_ANSWER, NOT_IN_ANSWER, ROUTES } from "./contact-data";

describe("contact data", () => {
  it("opens the failure email with its subject and template filled in", () => {
    const url = new URL(FAILURE_MAIL_HREF);
    expect(url.pathname).toBe("hello@uncoil.dev");
    expect(url.searchParams.get("subject")).toBe("One agent failure");
    expect(url.searchParams.get("body")).toBe(FAILURE_MAIL_BODY);
  });

  it("offers email only, never a call", () => {
    expect(JSON.stringify([ROUTES, BRING, IN_ANSWER, NOT_IN_ANSWER, FAILURE_MAIL_BODY])).not.toMatch(/\bcall\b|minute|timezone/i);
  });

  it("lists one featured route and mails each address its card shows", () => {
    expect(ROUTES.filter((r) => r.featured)).toHaveLength(1);
    for (const r of ROUTES) expect(r.href.startsWith(`mailto:${r.to}?subject=`)).toBe(true);
    expect(BRING).toHaveLength(4);
  });

  it("ties each thing to bring to a line the failure email really asks for", () => {
    const lines = FAILURE_MAIL_BODY.split("\n");
    for (const [, , line] of BRING) expect(lines).toContain(line);
  });
});
