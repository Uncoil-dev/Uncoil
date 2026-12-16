import { describe, expect, it } from "vitest";
import { comparisonWindows, EDGE_SEPARATOR, facetValues, parseTraceFilters, invalidTraceParam } from"./trace-filters";

const NOW = Date.UTC(2026, 9, 19, 12, 0, 0);
const DAY = 24 * 60 * 60 * 1000;
const parse = (query = "") => parseTraceFilters(new URLSearchParams(query), NOW);

describe("parseTraceFilters errorGroup", () => {
  it("keeps ids whose leading zero bytes were dropped by hex()", () => {
    expect(parse("errorGroup=666fce6f0861aa").errorGroup).toBe("666fce6f0861aa");
    expect(parse("errorGroup=00ab12cd34ef56ab").errorGroup).toBe("00ab12cd34ef56ab");
    expect(parse("errorGroup=zz").errorGroup).toBeUndefined();
  });
});

describe("facetValues", () => {
  it("returns undefined for empty input", () => {
    expect(facetValues(null)).toBeUndefined();
    expect(facetValues("")).toBeUndefined();
    expect(facetValues(",,")).toBeUndefined();
  });

  it("splits multiple values and removes duplicates", () => {
    expect(facetValues("a,b,a")).toEqual(["a", "b"]);
  });

  it("decodes each value individually so encoded commas survive", () => {
    expect(facetValues("a,b%2Cc")).toEqual(["a", "b,c"]);
  });

  it("drops values that are not valid URI encoding", () => {
    expect(facetValues("%E0%A4%A,ok")).toEqual(["ok"]);
  });

  it("caps value length and count", () => {
    expect(facetValues("x".repeat(300))?.[0]).toHaveLength(200);
    const many = Array.from({ length: 80 }, (_, i) => `v${i}`).join(",");
    expect(facetValues(many)).toHaveLength(50);
  });
});

describe("invalidTraceParam", () => {
  const check = (query: string) => invalidTraceParam(new URLSearchParams(query));

  it("accepts absent, empty and valid values", () => {
    expect(check("")).toBeNull();
    expect(check("status=&page=")).toBeNull();
    expect(check("status=error&from=1700000000000&to=1700000060000&page=2&pageSize=50")).toBeNull();
  });

  it("names an unknown status that would otherwise list every run", () => {
    expect(check("status=failed")).toBe("status");
  });

  it("names non-numeric or negative range and paging values", () => {
    expect(check("from=yesterday")).toBe("from");
    expect(check("to=-5")).toBe("to");
    expect(check("page=abc")).toBe("page");
    expect(check("pageSize=NaN")).toBe("pageSize");
  });
});

describe("parseTraceFilters", () => {
  it("defaults to the last 24 hours ending at the injected now", () => {
    const filters = parse();
    expect(filters.toMs).toBe(NOW);
    expect(filters.fromMs).toBe(NOW - DAY);
    expect(filters.status).toBe("all");
    expect(filters.direction).toBe("desc");
    expect(filters.facets).toEqual({});
  });

  it("clamps a future end time to now", () => {
    expect(parse(`to=${NOW + DAY}`).toMs).toBe(NOW);
  });

  it("limits the range to 90 days", () => {
    expect(parse(`from=0`).fromMs).toBe(NOW - 90 * DAY);
  });

  it("keeps at least one minute between from and to", () => {
    const filters = parse(`from=${NOW}`);
    expect(filters.fromMs).toBe(NOW - 60_000);
  });

  it("ignores negative and non-numeric numbers", () => {
    const filters = parse("minLatencyMs=-5&maxLatencyMs=abc&minTokens=10");
    expect(filters.minLatencyMs).toBeUndefined();
    expect(filters.maxLatencyMs).toBeUndefined();
    expect(filters.minTokens).toBe(10);
  });

  it("parses multi-value facets and excluded facets", () => {
    const filters = parse("modelId=a,b&not_modelId=c&status=error");
    expect(filters.facets).toEqual({ modelId: ["a", "b"] });
    expect(filters.excludeFacets).toEqual({ modelId: ["c"] });
    expect(filters.status).toBe("error");
  });

  it("parses an edge with the separator", () => {
    const edge = `tool:search${EDGE_SEPARATOR}model:gpt`;
    expect(parse(`edge=${encodeURIComponent(edge)}`).edge).toEqual({ from: "tool:search", to: "model:gpt" });
  });

  it("rejects malformed edges", () => {
    const enc = encodeURIComponent;
    expect(parse(`edge=${enc("tool:a")}`).edge).toBeUndefined();
    expect(parse(`edge=${enc(`tool:a${EDGE_SEPARATOR}bad`)}`).edge).toBeUndefined();
    expect(parse(`edge=${enc(`tool:a${EDGE_SEPARATOR}tool:b${EDGE_SEPARATOR}tool:c`)}`).edge).toBeUndefined();
  });

  it("accepts start and end markers as edge ends", () => {
    const edge = `__start__${EDGE_SEPARATOR}__end__`;
    expect(parse(`edge=${encodeURIComponent(edge)}`).edge).toEqual({ from: "__start__", to: "__end__" });
  });

  it("keeps a well-formed topic id and drops anything else", () => {
    expect(parse("topic=0a1b2c3d-2").topic).toBe("0a1b2c3d-2");
    expect(parse("topic=other").topic).toBe("other");
    expect(parse("topic=x'%20OR%201=1").topic).toBeUndefined();
  });

  it("trims the search text and treats a blank query as no search", () => {
    expect(parse("q=%20%20timeout%20").query).toBe("timeout");
    expect(parse("q=%20%20%20").query).toBeUndefined();
  });

  it("keeps page and page size to whole numbers a SQL offset can hold", () => {
    expect(parse("page=2.7&pageSize=25.5")).toMatchObject({ page: 2, pageSize: 25 });
    const huge = parse("page=1e300&pageSize=1e300");
    expect(Number.isSafeInteger(huge.page)).toBe(true);
    expect(Number.isSafeInteger((huge.page ?? 0) * (huge.pageSize ?? 0))).toBe(true);
    expect(huge.pageSize).toBeLessThanOrEqual(200);
  });
});

describe("comparisonWindows", () => {
  it("keeps the two periods from sharing a second, even when now has milliseconds", () => {
    const { current, previous } = comparisonWindows(7, NOW + 500);
    // Queries include both ends at second precision, so floor(from) and ceil(to) must not overlap.
    expect(Math.ceil(previous.to / 1000)).toBeLessThan(Math.floor(current.from / 1000));
    expect(current.to - current.from).toBe(7 * DAY);
    expect(previous.to - previous.from).toBe(7 * DAY - 1000);
  });
});

describe("failed-only trace filter", () => {
  it("keeps terminal failures separate from the broad error status", () => {
    expect(parse("failedOnly=1").failedOnly).toBe(true);
    expect(parse("status=error").failedOnly).toBeUndefined();
    expect(parse("failedOnly=0").failedOnly).toBeUndefined();
    expect(parse("status=error&failedOnly=1").status).toBe("error");
  });
});
