import { afterEach, describe, expect, it, vi } from "vitest";
import { Inngest, isInngestFunction } from "inngest";
import { inngest } from "./inngest";
import type { SpanIngestedEvent } from "./inngest";
import { inngestFunctions } from "@/inngest/functions";
import { GET } from "@/app/(frontend)/api/inngest/route";

describe("inngest client", () => {
  it("exports an Inngest instance with the app id", () => {
    expect(inngest).toBeInstanceOf(Inngest);
    expect(inngest.id).toBe("uncoil");
  });

  it("exposes functions for creating Inngest functions", () => {
    expect(typeof inngest.createFunction).toBe("function");
    expect(typeof inngest.send).toBe("function");
  });

  it("keeps event names stable for the typed event map", () => {
    const span: SpanIngestedEvent["name"] = "uncoil/span.received";
    expect(span).toBe("uncoil/span.received");
  });
});

// Every job the app should register with the Inngest server. Adding or removing a job means
// editing this list on purpose; a job dropped from the serve route by accident fails here.
const EXPECTED_FUNCTION_IDS = [
  "build-topic-map",
  "crash-digest",
  "daily-retention",
  "daily-topic-maps",
  "error-came-back",
  "label-runs",
  "label-runs-sweep",
  "process-alert",
  "process-span",
  "stop-unused-ai-check-levels",
];

// Inngest registers each onFailure handler as one more function of its own.
const WITH_FAILURE_HANDLER = ["process-alert", "process-span"];

describe("inngest serve route", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("serves exactly the expected background jobs", () => {
    const ids = inngestFunctions.map((fn) => fn.id()).sort();
    expect(ids).toEqual(EXPECTED_FUNCTION_IDS);
  });

  it("serves every job that a job module defines", () => {
    const modules = {
      ...import.meta.glob(["../inngest/**/*.ts", "!../inngest/**/*.test.ts"], { eager: true }),
      ...import.meta.glob("./inngest-functions.ts", { eager: true }),
    };
    const defined = Object.values(modules)
      .flatMap((mod) => Object.values(mod as Record<string, unknown>))
      .filter(isInngestFunction);
    expect(defined.length).toBeGreaterThan(0);
    for (const fn of defined) expect(inngestFunctions).toContain(fn);
  });

  it("reports every job to the Inngest server", async () => {
    // Dev mode answers the unsigned GET with the count it would register.
    vi.stubEnv("INNGEST_DEV", "1");
    const response = await GET(new Request("http://localhost:3000/api/inngest") as never, undefined as never);
    const body = await response.json() as { function_count?: number };
    expect(body.function_count).toBe(EXPECTED_FUNCTION_IDS.length + WITH_FAILURE_HANDLER.length);
  });
});
