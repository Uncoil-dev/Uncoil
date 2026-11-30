import { describe, expect, it } from "vitest";

import { answers, answerFaqJsonLd } from "./answers";

const internalHref = /^\/[a-z0-9][a-z0-9\-/]*$/;

describe("answers", () => {
  it("has entries", () => {
    expect(answers.length).toBeGreaterThan(0);
  });

  it("has unique, url-safe slugs", () => {
    const slugs = answers.map((a) => a.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const slug of slugs) expect(slug).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
  });

  it("has unique questions and titles", () => {
    const questions = answers.map((a) => a.question.trim().toLowerCase());
    const titles = answers.map((a) => a.title.trim().toLowerCase());
    expect(new Set(questions).size).toBe(questions.length);
    expect(new Set(titles).size).toBe(titles.length);
  });

  it("has non-empty text fields and points", () => {
    for (const a of answers) {
      expect(a.question.trim(), a.slug).not.toBe("");
      expect(a.title.trim(), a.slug).not.toBe("");
      expect(a.answer.trim(), a.slug).not.toBe("");
      expect(a.points.length, a.slug).toBeGreaterThan(0);
      for (const p of a.points) {
        expect(p.heading.trim(), a.slug).not.toBe("");
        expect(p.body.trim(), a.slug).not.toBe("");
      }
      const headings = a.points.map((p) => p.heading);
      expect(new Set(headings).size, `${a.slug} point headings`).toBe(headings.length);
    }
  });

  it("has well-formed, non-duplicated links", () => {
    for (const a of answers) {
      const links = [a.link, ...a.related];
      for (const l of links) {
        expect(l.href, `${a.slug}: ${l.href}`).toMatch(internalHref);
        expect(l.label.trim(), `${a.slug}: ${l.href}`).not.toBe("");
      }
      const hrefs = links.map((l) => l.href);
      expect(new Set(hrefs).size, `${a.slug} repeats a link`).toBe(hrefs.length);
    }
  });
});

describe("free-open-source-ai-agent-monitoring", () => {
  it("is listed with steps or points", () => {
    const a = answers.find((x) => x.slug === "free-open-source-ai-agent-monitoring");
    expect(a?.question.endsWith("?")).toBe(true);
    expect(a?.points.length).toBeGreaterThan(0);
  });
});

describe("alert-when-ai-agent-spends-too-much", () => {
  it("is listed with steps or points", () => {
    const a = answers.find((x) => x.slug === "alert-when-ai-agent-spends-too-much");
    expect(a?.question.endsWith("?")).toBe(true);
    expect(a?.points.length).toBeGreaterThan(0);
  });

  it("emits valid FAQPage structured data for every answer", () => {
    for (const a of answers) {
      const ld = answerFaqJsonLd(a);
      expect(ld["@context"], a.slug).toBe("https://schema.org");
      expect(ld["@type"], a.slug).toBe("FAQPage");
      expect(ld.mainEntity.length, a.slug).toBeGreaterThan(0);
      for (const q of ld.mainEntity) {
        expect(q["@type"], a.slug).toBe("Question");
        expect(q.name.trim(), a.slug).not.toBe("");
        expect(q.acceptedAnswer["@type"], a.slug).toBe("Answer");
        expect(q.acceptedAnswer.text.trim(), a.slug).not.toBe("");
      }
    }
  });
});

describe("trace-a-multi-agent-system", () => {
  const a = answers.find((x) => x.slug === "trace-a-multi-agent-system");

  it("links the trace anatomy docs and the orchestration patterns post", () => {
    expect(a?.link.href).toBe("/docs/trace-anatomy");
    expect(a?.related.map((l) => l.href)).toContain("/blog/multi-agent-orchestration-patterns");
  });

  it("uses only SDK names that the package exports", async () => {
    const sdk = await import("../../packages/ts-sdk/src/index");
    const code = a?.code?.[0]?.text ?? "";
    const imported = /import \{([^}]+)\} from "@uncoil\.dev\/sdk"/.exec(code)?.[1] ?? "";
    const names = imported.split(",").map((n) => n.trim()).filter(Boolean);
    expect(names.length).toBeGreaterThan(0);
    for (const n of names) expect(sdk, n).toHaveProperty(n);
  });
});
