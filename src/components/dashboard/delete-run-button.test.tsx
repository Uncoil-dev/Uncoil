// @vitest-environment node
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";

const access = vi.hoisted(() => ({ canAdmin: true }));
vi.mock("convex/react", () => ({ useQuery: () => access }));

import { DeleteRunButton, DeleteRunFacts, eraseRun } from "./delete-run-button";

afterEach(() => vi.unstubAllGlobals());

it("offers the button only to someone the server lets delete data", () => {
  const html = () => renderToStaticMarkup(<DeleteRunButton projectId="p1" runId="r1" className="" />);
  expect(html()).toContain("Delete run…");
  access.canAdmin = false;
  expect(html()).toBe("");
});

it("counts without the word, deletes the exact id with it, and passes on why the server refused", async () => {
  const fetcher = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () => Response.json({ runs: 1, steps: 4, recent: 0 }));
  vi.stubGlobal("fetch", fetcher);
  await eraseRun("p1", " run/1");
  await eraseRun("p1", " run/1", "DELETE");
  expect(fetcher.mock.calls.map(([, init]) => JSON.parse(String(init.body)))).toEqual([
    { kind: "run", values: [" run/1"], preview: true },
    { kind: "run", values: [" run/1"], confirmValue: " run/1", confirmationWord: "DELETE" },
  ]);
  fetcher.mockResolvedValue(Response.json({ error: "The deletion did not finish." }, { status: 503 }));
  await expect(eraseRun("p1", "r1", "DELETE")).rejects.toThrow("The deletion did not finish.");
});

it("says what stays, and warns while the run may still be going", () => {
  const html = (recent: number, complete?: boolean) => renderToStaticMarkup(<DeleteRunFacts preview={{ runs: 1, steps: 1, recent }} complete={complete} />);
  expect(html(0)).toContain("its one step will be deleted");
  expect(html(0)).toContain("dataset or experiment stay");
  expect(html(0)).not.toContain("last 10 minutes");
  expect(html(1)).toContain("last 10 minutes");
  expect(html(1, true)).not.toContain("last 10 minutes");
});
