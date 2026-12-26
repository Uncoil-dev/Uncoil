import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it, vi } from "vitest";

import { HOSTED_AI } from "./hosted-ai";
import { deletesLinkedRecords } from "../../convex/linkedRecords";
import { PURGE_NAMES } from "../../convex/projectData";
import { BACKUP_DAYS, TRACE_STORE_LOCATION, dataLocations, dataPlaceSummary, retentionRows, traceStorageSentence } from "./data-locations";

describe("dataLocations", () => {
  it("has entries", () => {
    expect(dataLocations.length).toBeGreaterThan(0);
  });

  it("has no empty required fields", () => {
    for (const entry of dataLocations) {
      for (const key of ["what", "where", "place", "note"] as const) {
        expect(entry[key].trim(), `${entry.what}.${key}`).not.toBe("");
      }
    }
  });

  it("uses only known eu values", () => {
    for (const entry of dataLocations) {
      expect(["yes", "no", "own"]).toContain(entry.eu);
    }
  });

  it("is listed row by row on the data regions docs page", () => {
    const page = readFileSync(join(process.cwd(), "content/docs/data-regions.mdoc"), "utf8");
    for (const entry of dataLocations) {
      expect(page, entry.what).toContain(`| ${entry.what} | ${entry.where} | ${entry.place} |`);
    }
    expect(page).toContain(`after ${BACKUP_DAYS} days`);
  });

  it("has no duplicate entries", () => {
    const whats = dataLocations.map((e) => e.what.toLowerCase());
    expect(new Set(whats).size).toBe(whats.length);
    const pairs = dataLocations.map((e) => `${e.where}|${e.place}`.toLowerCase());
    expect(new Set(pairs).size).toBe(pairs.length);
  });

  it("falls back to a non-empty place for the trace store", () => {
    const trace = dataLocations.find((e) => e.eu === "own");
    expect(trace).toBeDefined();
    expect(trace?.place).toBe(TRACE_STORE_LOCATION ?? "A server we run, not a shared cloud");
    if (TRACE_STORE_LOCATION !== null) expect(TRACE_STORE_LOCATION.trim()).not.toBe("");
  });

  it("mentions the backup retention window in the backup note", () => {
    const backup = dataLocations.find((e) => e.where === "Cloudflare R2");
    expect(backup?.note).toContain(`${BACKUP_DAYS} days`);
  });
});

describe("numeric constants", () => {
  it("has a sane backup window", () => {
    expect(Number.isInteger(BACKUP_DAYS)).toBe(true);
    expect(BACKUP_DAYS).toBeGreaterThan(0);
    expect(BACKUP_DAYS).toBeLessThanOrEqual(365);
  });

  it("lists each plan once with positive whole-day retention", () => {
    const names = retentionRows.map(([name]) => name);
    expect(new Set(names).size).toBe(names.length);
    for (const [name, days] of retentionRows) {
      expect(name.trim()).not.toBe("");
      expect(Number.isInteger(days), name).toBe(true);
      expect(days, name).toBeGreaterThan(0);
    }
  });

  it("never shortens retention on higher plans", () => {
    const days = retentionRows.map(([, d]) => d);
    expect(days).toEqual([...days].sort((a, b) => a - b));
  });
});

describe("dataPlaceSummary", () => {
  it("counts every row and only the rows outside the EU", () => {
    const rows = [
      { what: "a", where: "x", place: "p", eu: "yes", note: "n" },
      { what: "b", where: "y", place: "q", eu: "no", note: "n" },
      { what: "c", where: "z", place: "r", eu: "own", note: "n" },
    ] as const;
    expect(dataPlaceSummary(rows)).toEqual({ total: 3, outsideEu: 1, outsideEuWord: "One" });
  });

  it("matches the published table", () => {
    expect(dataPlaceSummary().total).toBe(dataLocations.length);
  });
});

describe("traceStorageSentence", () => {
  it("places traces where the trace store row does, not in Ireland with the account data", () => {
    const sentence = traceStorageSentence();
    expect(sentence).toContain(`${TRACE_STORE_LOCATION}`);
    expect(sentence).not.toMatch(/traces[^.]*Ireland/i);
  });
});

describe("security page promises", () => {
  const page = readFileSync(new URL("../app/(frontend)/security/page.tsx", import.meta.url), "utf8");
  const policy = readFileSync(new URL("../../SECURITY.md", import.meta.url), "utf8");

  it("states the report acknowledgement time and breach notice window written in SECURITY.md", () => {
    for (const text of [page, policy.replace(/\s+/g, " ")]) {
      expect(text).toMatch(/we aim to answer (every report )?within 5 working days/i);
      expect(text).toContain("without undue delay, and we aim to do it within 72 hours");
    }
  });

  it("says what deleting a project and the daily clean-up really do", () => {
    const card = readFileSync(new URL("../components/marketing/security/your-data.tsx", import.meta.url), "utf8");
    const answer = readFileSync(new URL("../app/(frontend)/api/projects/[projectId]/delete/route.ts", import.meta.url), "utf8");
    expect(answer).toContain("so the project was not deleted");
    expect(card).toContain("if that fails, the project is not deleted");
    // Payment records are the one kind the deletion leaves, and a missed hourly job would make the terminal key sentence untrue.
    expect(PURGE_NAMES).not.toContain("aiCheckTopups");
    expect(card).toContain("Payment records stay.");
    const crons = readFileSync(new URL("../../convex/crons.ts", import.meta.url), "utf8");
    expect(crons).toMatch(/hours: 1 \}, internal\.deviceLogins\.cleanup/);
    expect(page).toContain("Requests that expire are deleted every hour.");
    // Alerts and check results are only counted unless the deployment is told to delete them.
    vi.stubEnv("UNCOIL_RETENTION_LINKED", "");
    expect(deletesLinkedRecords()).toBe(false);
    vi.unstubAllEnvs();
    expect(card).toContain("Alerts, comments and AI check results stay until you delete the project.");
  });

  it("does not say redaction is unconditional or name cipher versions it cannot show", () => {
    expect(page).not.toMatch(/TLS 1\.3|AES-256/);
    expect(page).toContain("on by default");
  });

  it("uses the same encryption wording on every page", () => {
    const files = [
      "../app/(frontend)/security/page.tsx",
      "../app/(frontend)/privacy/page.tsx",
      "../components/marketing/home/rounds/security.tsx",
      "../components/marketing/company/span-path.tsx",
    ];
    const sentences = files.flatMap((file) => readFileSync(new URL(file, import.meta.url), "utf8").split(/[.\n"]\s/));
    const atRest = sentences.filter((sentence) => /at rest/i.test(sentence));
    expect(atRest.length).toBeGreaterThan(0);
    for (const sentence of atRest) expect(sentence).toMatch(/^Account data .*backups .*encrypted at rest/);
    expect(sentences.join(" ")).not.toMatch(/TLS 1\.3|AES-256/);
  });
});

describe("email storage wording", () => {
  const read = (file: string) => readFileSync(new URL(file, import.meta.url), "utf8");

  it("says on the privacy and security pages that Resend stores emails outside the EU, as the table does", () => {
    const row = dataLocations.find((entry) => entry.where === "Resend");
    expect(row).toMatchObject({ place: "United States", eu: "no" });
    for (const file of ["../app/(frontend)/privacy/page.tsx", "../app/(frontend)/security/page.tsx"]) {
      const sentences = read(file).split(/[.\n"]\s/).filter((sentence) => sentence.includes("Resend"));
      expect(sentences.length, file).toBeGreaterThan(0);
      expect(sentences.join(" "), file).toMatch(/outside the EU|in the United States/);
      expect(sentences.join(" "), file).not.toMatch(/Ireland/);
    }
  });
});

describe("AI provider wording", () => {
  it("names only the AI company that hosted-ai.ts allows, in the table and on the privacy and security pages", () => {
    const row = dataLocations.find((entry) => entry.what === "AI checks and AI answers");
    expect(row?.where).toContain(HOSTED_AI.name);
    expect(row?.note).toMatch(/^Off until an owner or admin/);
    for (const file of ["../app/(frontend)/privacy/page.tsx", "../app/(frontend)/security/page.tsx"]) {
      const text = readFileSync(new URL(file, import.meta.url), "utf8");
      expect(text, file).toContain("HOSTED_AI.name");
      expect(text, file).not.toContain("OpenCode");
    }
  });
});
