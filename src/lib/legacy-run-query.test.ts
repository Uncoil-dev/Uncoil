import { describe, expect, it } from "vitest";
import RunsPage from "@/app/(frontend)/dashboard/[projectId]/runs/page";
import RunDetailPage from "@/app/(frontend)/dashboard/[projectId]/runs/[runId]/page";
import SessionDetailPage from "@/app/(frontend)/dashboard/[projectId]/sessions/[sessionId]/page";
import UserDetailPage from "@/app/(frontend)/dashboard/[projectId]/users/[userId]/page";
import { legacyRunQuery } from "./legacy-run-query";

describe("legacyRunQuery", () => {
  it("turns status=failed into the errors-only filter", () => {
    expect(legacyRunQuery({ status: "failed" })).toBe("status=error");
  });

  it("drops run statuses that Tracing cannot filter on", () => {
    expect(legacyRunQuery({ status: "running" })).toBe("");
  });

  it("turns days=N into a range of N days", () => {
    expect(legacyRunQuery({ days: "7" })).toBe("range=7d");
    expect(legacyRunQuery({ days: "90" })).toBe("range=90d");
  });

  it("uses the 24-hour range for days=1", () => {
    expect(legacyRunQuery({ days: "1" })).toBe("range=24h");
  });

  it("ignores a days value that is not a Tracing range", () => {
    expect(legacyRunQuery({ days: "abc" })).toBe("");
  });

  it("turns sort=duration into slowest first", () => {
    expect(legacyRunQuery({ sort: "duration" })).toBe("sort=latency&dir=desc");
  });

  it("renames model to modelId", () => {
    expect(legacyRunQuery({ model: "gpt-5" })).toBe("modelId=gpt-5");
  });

  it("renames session to sessionId and limit to pageSize", () => {
    expect(legacyRunQuery({ session: "s_1", limit: "25" })).toBe("sessionId=s_1&pageSize=25");
  });

  it("turns sort=spans into most steps first", () => {
    expect(legacyRunQuery({ sort: "spans" })).toBe("sort=steps&dir=desc");
  });

  it("renames minCost to minCostUsd", () => {
    expect(legacyRunQuery({ minCost: "0.5" })).toBe("minCostUsd=0.5");
  });

  it("keeps keys Tracing already understands", () => {
    expect(legacyRunQuery({ q: "timeout", trace: "run_1" })).toBe("q=timeout&trace=run_1");
  });
});

describe("old Runs page", () => {
  it("redirects to Tracing with the filters translated", async () => {
    const redirectTo = await RunsPage({
      params: Promise.resolve({ projectId: "p1" }),
      searchParams: Promise.resolve({ status: "failed", days: "7" }),
    }).then(() => null, (error: { digest?: string }) => error.digest?.split(";")[2]);
    expect(redirectTo).toBe("/dashboard/p1/tracing?status=error&range=7d");
  });
});

describe("old run detail page", () => {
  const redirectFor = (runId: string) =>
    RunDetailPage({ params: Promise.resolve({ projectId: "p1", runId }) }).then(
      () => null,
      (error: { digest?: string }) => error.digest?.split(";")[2],
    );

  it("keeps an already-encoded run id encoded once", async () => {
    expect(await redirectFor("run%2F1")).toBe("/dashboard/p1/tracing/run%2F1");
  });

  it("does not throw on a malformed percent sequence", async () => {
    expect(await redirectFor("run%E0%A4%A")).toBe("/dashboard/p1/tracing/run%25E0%25A4%25A");
  });
});

describe("old session and user detail pages", () => {
  const redirectOf = (render: Promise<unknown>) =>
    render.then(() => null, (error: { digest?: string }) => error.digest?.split(";")[2]);

  it("keeps a valid session id encoded once", async () => {
    expect(await redirectOf(SessionDetailPage({ params: Promise.resolve({ projectId: "p1", sessionId: "s%2F1" }) }))).toBe(
      "/dashboard/p1/sessions?id=s%2F1",
    );
  });

  it("does not throw on a malformed percent sequence in a session or user id", async () => {
    expect(await redirectOf(SessionDetailPage({ params: Promise.resolve({ projectId: "p1", sessionId: "s%E0%A4%A" }) }))).toBe(
      "/dashboard/p1/sessions?id=s%25E0%25A4%25A",
    );
    expect(await redirectOf(UserDetailPage({ params: Promise.resolve({ projectId: "p1", userId: "u%" }) }))).toBe(
      "/dashboard/p1/users?id=u%25",
    );
  });
});
