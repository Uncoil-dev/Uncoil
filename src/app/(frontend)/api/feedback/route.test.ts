import { ConvexError } from "convex/values";
import { NextRequest } from "next/server";
import { beforeEach, expect, test, vi } from "vitest";

const mutation = vi.fn(async (): Promise<string | null> => "score1");
vi.mock("@/lib/convex-server", () => ({ getAuthedConvexClient: async () => ({ mutation }) }));
vi.mock("@/lib/convex", () => ({ getConvexClient: () => ({ mutation }) }));

vi.mock("@/lib/api-key-auth", () => ({ lookupProjectByKeyHash: async () => ({ _id: "p1" }), keyAccessError: () => null }));
vi.mock("@/lib/api-keys", () => ({ isUncoilApiKey: () => true, hashApiKey: () => "hash", getWrongRegionApiKeyResponse: () => null }));

const { POST } = await import("./route");

const send = (body: unknown) =>
  POST(new NextRequest("https://uncoil.test/api/feedback", { method: "POST", body: JSON.stringify(body) }));
const valid = { projectId: "p1", traceId: "t1", value: 1 };

beforeEach(() => mutation.mockClear());

test("a missing required field is named in the error", async () => {
  for (const field of ["projectId", "traceId", "value"] as const) {
    const response = await send({ ...valid, [field]: undefined });
    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({ error: `${field} is required` });
  }
  expect(mutation).not.toHaveBeenCalled();
});

test("a body that is not a JSON object is rejected instead of failing", async () => {
  for (const body of [null, 5, "text", [1]]) {
    const response = await send(body);
    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({ error: "Request body must be a JSON object" });
  }
  expect(mutation).not.toHaveBeenCalled();
});

test("objects, arrays and null are rejected as feedback values", async () => {
  for (const value of [{ score: 1 }, [1], null]) {
    const response = await send({ ...valid, value });
    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({ error: "value must be a number, true/false, or text" });
  }
  expect(mutation).not.toHaveBeenCalled();
});

test("number, boolean and text values are still recorded for a signed-in user", async () => {
  for (const value of [4, true, "great"]) {
    const response = await send({ ...valid, value });
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ ok: true, scoreId: "score1" });
  }
  expect(mutation).toHaveBeenCalledTimes(3);
});

test("an unknown kind or a value that does not fit dataType is a 422 naming the problem", async () => {
  const cases: [Record<string, unknown>, string][] = [
    [{ kind: "heart" }, "kind must be thumb, star or text"],
    [{ dataType: "rating" }, "dataType must be numeric, boolean, categorical or text"],
    [{ dataType: "boolean", value: 1 }, "value must be true or false when dataType is boolean"],
    [{ dataType: "text", value: 1 }, "value must be text when dataType is text"],
    [{ kind: "thumb", value: 1 }, "value must be true or false when kind is thumb"],
    [{ kind: "star", name: "stars", value: "five" }, "value must be a number when kind is star"],
    [{ value: "  " }, "a text value must have 1 to 1,000 characters"],
    [{ traceId: 7 }, "traceId must be text"],
  ];
  for (const [extra, error] of cases) {
    const response = await send({ ...valid, ...extra });
    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({ error });
  }
  expect(mutation).not.toHaveBeenCalled();
});

test("legacy Python null options behave like omitted options", async () => {
  const response = await send({ ...valid, name: "quality", value: 0, kind: "text", dataType: null, spanId: null, comment: null, reason: null, endUserId: null, dedupeKey: null });
  expect(response.status).toBe(201);
  expect(mutation).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ value: 0, spanId: undefined }));
});

test.each([[false, "boolean"], [0, "numeric"], ["ok", "text"]] as const)("infers a legacy API score type for %s", async (value, dataType) => {
  const response = await POST(new NextRequest("https://uncoil.test/api/feedback", {
    method: "POST", headers: { authorization: "Bearer test" },
    body: JSON.stringify({ ...valid, name: "quality", value, kind: "text", dataType: null, spanId: null, comment: null }),
  }));
  expect(response.status).toBe(201);
  expect(mutation).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ value, dataType, scoreName: "quality", spanId: undefined }));
});

const sendWithKey = (body: unknown) =>
  POST(new NextRequest("https://uncoil.test/api/feedback", { method: "POST", headers: { authorization: "Bearer test" }, body: JSON.stringify(body) }));

test("a score for a run that is not stored yet is accepted and says it is waiting", async () => {
  mutation.mockResolvedValueOnce(null);
  const response = await sendWithKey({ ...valid, name: "quality" });
  expect(response.status).toBe(202);
  expect(await response.json()).toMatchObject({ ok: true, status: "waiting_for_run" });
});

test("a refusal that the server explains is passed on", async () => {
  mutation.mockRejectedValueOnce(new ConvexError({ status: 429, message: "Too many scores wait for their runs." }));
  const response = await sendWithKey(valid);
  expect(response.status).toBe(429);
  expect(await response.json()).toEqual({ error: "Too many scores wait for their runs." });
});

test("a save that lost to parallel saves is tried again", async () => {
  mutation.mockRejectedValueOnce(new Error('{"code":"OptimisticConcurrencyControlFailure"}'));
  expect((await sendWithKey(valid)).status).toBe(201);
  expect(mutation).toHaveBeenCalledTimes(2);
});

test("a failed save with a valid key is not reported as an access problem", async () => {
  mutation.mockRejectedValueOnce(new Error("database unavailable"));
  const response = await sendWithKey(valid);
  expect(response.status).toBe(503);
  expect(await response.json()).toEqual({ error: "Feedback could not be saved. Try again." });
});
