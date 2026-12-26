import { describe, expect, it } from "vitest";
import { redactJudgeText } from "../src/lib/judge-redaction";

describe("judge diagnostic redaction", () => {
  it("preserves bounded diagnostics and masks adjacent sensitive values", () => {
    const id = "12345678-1234-4234-8234-123456789012";
    expect(redactJudgeText(`${id}, 2024-02-29T12:34:56Z a@example.test +1 (555) 123-4567`))
      .toBe(`${id}, 2024-02-29T12:34:56Z [REDACTED_EMAIL] +[REDACTED_PHONE]`);
    const key = "sk-" + "synthetic1234567890abcdef";
    const output = redactJudgeText(`é (${key})\n${id}`);
    expect(output.includes(key)).toBe(false);
    expect(redactJudgeText(output)).toBe(output);
  });

  it("keeps dates and booking times in any common form, so a judge can see a wrong one", () => {
    for (const text of ["21.11.2026", "Termin 16.07.2026 13:00", "2026-11-05 08:30", "05-11-2026"]) expect(redactJudgeText(text)).toBe(text);
    expect(redactJudgeText("ring 21.11.2026 0113 496 0077")).not.toContain("496 0077");
  });

  it("still hides a birth date, in other languages and on the next line too", () => {
    for (const text of ["dob: 03.02.1990", '{"date_of_birth":"03-02-1990"}', "Born 1990-02-03", "Date of birth:\n03.02.1990", "Geburtsdatum: 03.02.1990", "geb. 03.02.1990", "d.o.b. 03/02/1990", "Né le 03/02/1990", '"dob":\n  "1990-02-03"', "fødselsdato 03.02.1990", "Fecha de nacimiento: 03-02-1990"]) expect(redactJudgeText(text)).not.toContain("1990");
  });

  it("hides an old date without a label, and a number that only looks like a date", () => {
    for (const text of ["name,dob\nAnna,03.02.1990", '{"dob":{"value":"03.02.1990"}}', "data urodzenia: 03.02.1990", "03/02/1990"]) expect(redactJudgeText(text)).toMatch(/\[REDACTED_DATE\]/);
    for (const text of ["2012-34-56", "55.12.2034"]) expect(redactJudgeText(text)).toBe("[REDACTED_PHONE]");
  });

  it("reads a long hostile text quickly", () => {
    const started = Date.now();
    for (const word of ["birth", "geburt", "fødsels", "1990-02-03 birth"]) redactJudgeText(word.repeat(20_000));
    expect(Date.now() - started).toBeLessThan(3_000);
  });
});
