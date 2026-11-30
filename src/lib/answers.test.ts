import { describe, expect, it } from "vitest";

import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { answers, answerFaqJsonLd } from "./answers";
import { glossaryTerms } from "./glossary";
import { getDocs } from "./markdoc-docs";
import { productFeatureSlugs } from "./product-features";
import { comparisons, integrationPages } from "./seo-pages";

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

describe("answer links resolve", () => {
  const dirSlugs = (dir: string) => new Set(readdirSync(join(process.cwd(), dir)));
  const known: Record<string, Set<string>> = {
    glossary: new Set(glossaryTerms.map((t) => t.slug)),
    docs: new Set(getDocs().map((d) => d.slug)),
    product: new Set<string>(productFeatureSlugs),
    integrations: new Set(integrationPages.map((p) => p.slug)),
    compare: new Set(comparisons.map((c) => c.slug)),
    answers: new Set(answers.map((a) => a.slug)),
    tools: dirSlugs("src/app/(frontend)/tools"),
  };

  it("points every link at an existing page", () => {
    for (const a of answers) {
      for (const l of [a.link, ...a.related]) {
        const [section, slug, ...rest] = l.href.split("/").filter(Boolean);
        if (section === "blog") {
          expect(existsSync(join(process.cwd(), "content/blog", `${slug}.mdoc`)), `${a.slug}: ${l.href}`).toBe(true);
        } else if (known[section]) {
          if (slug) expect(known[section].has(slug), `${a.slug}: ${l.href}`).toBe(true);
          expect(rest, `${a.slug}: ${l.href}`).toEqual([]);
        } else {
          expect(existsSync(join(process.cwd(), "src/app/(frontend)", section, "page.tsx")), `${a.slug}: ${l.href}`).toBe(true);
        }
      }
    }
  });
});

describe("answer extras", () => {
  it("has non-empty steps and tables where present", () => {
    for (const a of answers) {
      for (const s of a.steps ?? []) {
        expect(s.heading.trim(), a.slug).not.toBe("");
        expect(s.body.trim(), a.slug).not.toBe("");
      }
      if (a.table) {
        expect(a.table.rows.length, a.slug).toBeGreaterThan(0);
        for (const r of a.table.rows) expect(r.length, a.slug).toBe(a.table.columns.length);
      }
    }
  });

  it("has non-empty code samples where present", () => {
    for (const a of answers) {
      for (const c of a.code ?? []) {
        expect(c.label.trim(), a.slug).not.toBe("");
        expect(c.text.trim(), a.slug).not.toBe("");
      }
    }
  });

  it("lists the cost answer", () => {
    const a = answers.find((x) => x.slug === "track-ai-agent-costs");
    expect(a?.table?.rows.map((r) => r[0])).toEqual(["Tokens", "Retries", "Tool calls"]);
  });
});

describe("debug-failing-ai-agent-run", () => {
  it("is listed with steps or points", () => {
    const a = answers.find((x) => x.slug === "debug-failing-ai-agent-run");
    expect(a?.question.endsWith("?")).toBe(true);
    expect(a?.points.length).toBeGreaterThan(0);
  });
});

describe("what-is-ai-agent-observability", () => {
  it("is listed with steps or points", () => {
    const a = answers.find((x) => x.slug === "what-is-ai-agent-observability");
    expect(a?.question.endsWith("?")).toBe(true);
    expect(a?.points.length).toBeGreaterThan(0);
  });
});

describe("find-costliest-tool-or-model-call", () => {
  it("is listed with steps or points", () => {
    const a = answers.find((x) => x.slug === "find-costliest-tool-or-model-call");
    expect(a?.question.endsWith("?")).toBe(true);
    expect(a?.points.length).toBeGreaterThan(0);
  });
});

describe("add-tracing-to-openai-or-langgraph-agent", () => {
  it("is listed with steps or points", () => {
    const a = answers.find((x) => x.slug === "add-tracing-to-openai-or-langgraph-agent");
    expect(a?.question.endsWith("?")).toBe(true);
    expect(a?.points.length).toBeGreaterThan(0);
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

  it("links the trace anatomy docs and the handoff glossary entry", () => {
    expect(a?.link.href).toBe("/docs/trace-anatomy");
    expect(a?.related.map((l) => l.href)).toContain("/glossary/agent-handoff");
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

describe("send-opentelemetry-traces-from-an-ai-agent", () => {
  it("states the documented endpoint, auth header and JSON protocol", () => {
    const a = answers.find((x) => x.slug === "send-opentelemetry-traces-from-an-ai-agent");
    expect(a).toBeDefined();
    const text = JSON.stringify(a);
    expect(text).toContain("https://eu.cloud.uncoil.dev/api/otel");
    expect(text).toContain("Authorization=Bearer%20uncoil_sk_live_");
    expect(text).toContain("http/json");
  });
});
