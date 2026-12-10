import { beforeEach, describe, expect, it, vi } from "vitest";

const sql: string[] = [];
vi.mock("./tinybird", () => ({
  sqlString: (value: string) => value.replace(/'/g, "''"),
  tinybirdRows: async (query: string) => {
    sql.push(query);
    return [{ environment: "production", runs: "12" }, { environment: "staging", runs: 3 }];
  },
}));

const { listEnvironments } = await import("./tinybird-environments");

beforeEach(() => { sql.length = 0; });

describe("listEnvironments", () => {
  it("returns named environments with run counts, scoped to one project", async () => {
    expect(await listEnvironments("p'1")).toEqual([{ value: "production", runs: 12 }, { value: "staging", runs: 3 }]);
    expect(sql[0]).toContain("projectId = 'p''1'");
    expect(sql[0]).toContain("environment != ''");
  });
});
