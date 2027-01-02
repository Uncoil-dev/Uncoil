import { describe, expect, it } from "vitest";
import { countsFirstRun, QUIET_AFTER_MS, QUIET_CONNECTED_MS, clockText, liveState, shownRun, timerText, type LiveFacts, type LiveRun } from "./live-state";

const openedAt = new Date(2026, 11, 28, 14, 2).getTime();
const iso = (seconds: number) => new Date(openedAt + seconds * 1000).toISOString();
const run = (status: LiveRun["status"], runId = "run_1"): LiveRun => ({ runId, status, startedAt: iso(60), ...(status === "running" ? {} : { finishedAt: iso(120) }) });
const facts = (extra: Partial<LiveFacts> = {}): LiveFacts => ({
  now: openedAt + 8000, openedAt, projectCreatedAt: openedAt, runs: [], run: null, keyUsedAt: null, hasKey: true,
  online: true, health: "healthy", tab: "agent", copiedAt: null, probe: { state: "idle" }, ...extra,
});
const texts = (extra?: Partial<LiveFacts>) => liveState(facts(extra)).rows.map((row) => row.text);
const withRun = (item: LiveRun, extra: Partial<LiveFacts> = {}) => facts({ runs: [item], run: item, now: openedAt + 150_000, ...extra });

describe("liveState while waiting", () => {
  it("counts from when the page opened and shows the empty run", () => {
    const state = liveState(facts());
    expect(state.header).toEqual({ text: "Listening", listening: true });
    expect(state.rows.map(({ state, text, right }) => [state, text, right])).toEqual([["done", "Project created", "14:02"], ["now", "Waiting for your agent", "0:08"], ["todo", "First run", ""]]);
    expect(state.body).toEqual({ kind: "waiting", example: true });
  });

  it("says connected once a key was used, but not when only our own test run used it", () => {
    expect(texts({ keyUsedAt: openedAt + 5000 })).toEqual(["Project created", "Connected", "Waiting for the first run"]);
    expect(texts({ keyUsedAt: openedAt + 5000, runs: [run("completed", "onboarding-1")] })[1]).toBe("Waiting for your agent");
    // The key's time can reach the page a moment before the test run does.
    expect(texts({ keyUsedAt: openedAt + 5000, probe: { state: "sending" } })[1]).toBe("Waiting for your agent");
  });

  it.each(["doctor_1", "test_trace_1"])("takes the SDK's own check %s as connected, not as a first run", (runId) => {
    const runs = [run("completed", runId), run("completed", "onboarding-1")];
    expect(shownRun(runs)).toBeNull();
    expect(texts({ runs, now: openedAt + 70_000 }).slice(1)).toEqual(["Connected", "Waiting for the first run"]);
  });

  it("does not take a run kept from the log checker as a connected agent", () => {
    const runs = [run("failed", "kept_1")];
    expect(shownRun(runs)).toBeNull();
    expect(texts({ runs }).slice(1)).toEqual(["Waiting for your agent", "First run"]);
  });

  it.each(["agent", "hand"] as const)("offers help only after the wait for the %s tab, counted from the last copy", (tab) => {
    const at = (ms: number, copiedAt: number | null = null) => liveState(facts({ tab, copiedAt, now: openedAt + ms }));
    expect(at(QUIET_AFTER_MS[tab] - 1000).body.kind).toBe("waiting");
    expect(at(QUIET_AFTER_MS[tab]).body.kind).toBe("help");
    expect(at(QUIET_AFTER_MS[tab]).rows[1].text).toBe("Nothing from your agent yet");
    expect(at(QUIET_AFTER_MS[tab], openedAt + 60_000).body.kind).toBe("waiting");
  });

  it("offers a test run only to a tab that holds the key, and shows its result in place of the tips", () => {
    const quiet = { now: openedAt + 400_000 };
    expect(liveState(facts(quiet)).body).toMatchObject({ button: "send" });
    expect(liveState(facts({ ...quiet, hasKey: false })).body).toMatchObject({ button: null, text: expect.stringContaining("uncoil doctor") });
    expect(liveState(facts({ ...quiet, probe: { state: "sending" } })).body).toMatchObject({ button: "sending" });
    expect(liveState(facts({ ...quiet, probe: { state: "accepted" } })).body).toMatchObject({ title: "Your key works.", points: [] });
    expect(liveState(facts({ ...quiet, probe: { state: "failed", message: "Key paused." } })).body).toMatchObject({ title: "The test run did not get in.", text: "Key paused." });
  });

  it("gives a connected agent without a run its own hint, counted from this visit", () => {
    const at = (ms: number) => liveState(facts({ keyUsedAt: openedAt - 86_400_000, now: openedAt + ms })).body;
    expect(at(QUIET_CONNECTED_MS - 1000).kind).toBe("waiting");
    expect(at(QUIET_CONNECTED_MS)).toMatchObject({ kind: "help", title: "Your key works, but no run has come in.", points: [expect.stringContaining("Uncoil Warning"), expect.stringContaining("web requests alone make no run")] });
  });

  it("puts an offline browser, an outage and paused keys before the tips", () => {
    const quiet = { now: openedAt + 400_000 };
    const seen = (extra: Partial<LiveFacts>) => { const state = liveState(facts({ ...quiet, ...extra })); return [state.header.text, state.body.kind === "note" ? state.body.title : state.body.kind]; };
    expect(seen({ online: false, health: "down" })).toEqual(["Offline", "You are offline."]);
    expect(seen({ health: "unreachable" })).toEqual(["Offline", "This browser can't reach Uncoil."]);
    expect(seen({ health: "down" })).toEqual(["Problem on our side", "Uncoil is having a problem right now, on our side."]);
    expect(seen({ keyPaused: true })).toEqual(["Listening", "This project's keys are paused."]);
  });
});

describe("liveState once a run is there", () => {
  it("shows a good, a failed and a stopped run, each in its own words", () => {
    const row = (status: LiveRun["status"]) => { const { state, text, right } = liveState(withRun(run(status))).rows[2]; return [state, text, right]; };
    expect(row("completed")).toEqual(["done", "First run is in", "14:04"]);
    expect(row("failed")).toEqual(["bad", "First run is in, and it failed", "14:04"]);
    expect(row("cancelled")).toEqual(["done", "First run is in. It was stopped early", "14:04"]);
  });

  it("says a run is going before it says it is in", () => {
    const state = liveState(withRun(run("running")));
    expect(state.rows[2]).toMatchObject({ state: "now", text: "Your agent is running", right: "1:30", timer: true });
    expect(state).toMatchObject({ lit: false, body: { kind: "steps" } });
  });

  it("wins over an offline browser, an outage and paused keys", () => {
    const state = liveState(withRun(run("completed"), { online: false, health: "down", keyPaused: true }));
    expect(state).toMatchObject({ header: { text: "Connected" }, body: { kind: "steps" }, lit: true });
  });

  it("calls it the latest run in a project that was connected before", () => {
    expect(liveState(withRun(run("completed"), { connectedBefore: true })).rows[2].text).toBe("Latest run");
    expect(liveState(withRun(run("failed"), { connectedBefore: true })).rows[2]).toMatchObject({ state: "bad", text: "Latest run failed" });
  });

  it("keeps the sentence for screen readers still while the timers run", () => {
    const at = (now: number) => liveState(facts({ keyUsedAt: openedAt + 1000, now })).say;
    expect(at(openedAt + 9000)).toBe(at(openedAt + 10_000));
    expect(liveState(withRun(run("completed"))).say).toBe("First run is in.");
  });
});

describe("shownRun", () => {
  it("follows the newest run that ended, else the one still going", () => {
    const failed = run("failed", "a"), fixed = run("completed", "b"), going = run("running", "c");
    expect(shownRun([going, fixed, failed])).toBe(fixed);
    expect(shownRun([going])).toBe(going);
    expect(shownRun([])).toBeNull();
  });
});

describe("times", () => {
  it("shows a timer that never runs below zero, and a date for another day", () => {
    expect([timerText(-5000), timerText(65_000), timerText(3_723_000)]).toEqual(["0:00", "1:05", "1:02:03"]);
    expect(clockText(openedAt - 86_400_000, openedAt)).toBe("27 Dec");
    expect(clockText(undefined, openedAt)).toBe("");
  });
});

describe("counting the first run", () => {
  it("counts in the dashboard only when the project had no runs before and the person can save it", () => {
    expect(countsFirstRun({ ownPage: false, hadRuns: false, canAdmin: true })).toBe(true);
    expect(countsFirstRun({ ownPage: false, hadRuns: true, canAdmin: true })).toBe(false);
    expect(countsFirstRun({ ownPage: false, hadRuns: undefined, canAdmin: true })).toBe(false);
    expect(countsFirstRun({ ownPage: false, hadRuns: false, canAdmin: false })).toBe(false);
    expect(countsFirstRun({ ownPage: true, hadRuns: undefined, canAdmin: false })).toBe(true);
  });
});
