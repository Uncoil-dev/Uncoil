import { describe, expect, it } from "vitest";
import { APPLY_FIELDS, APPLY_HREF, PROGRAMS } from "./startups-data";

describe("startups programs", () => {
  it("halves the list price for startups and zeroes it for the free programs", () => {
    const [startups, students, oss] = PROGRAMS;
    expect(startups.rows.map((r) => [r.plan, r.list, r.pay])).toEqual([["Pro", "$19", "$9.50"], ["Team", "$39", "$19.50"]]);
    expect(students.rows[0].pay).toBe("$0");
    expect(oss.rows[0].pay).toBe("$0");
  });

  it("builds the apply link from the form fields", () => {
    const body = decodeURIComponent(APPLY_HREF.split("body=")[1]);
    for (const f of APPLY_FIELDS) expect(body).toContain(f);
  });
});
