import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";

import { promptLines } from "./story.ts";
import { RUN_A, RUN_B, PLAN_CALL, modelCalls, tokens, totalCost, type ExampleSpan } from "./run-data.ts";
import { CASES, sparkTags, topSteps } from "./cases.ts";
import { logLines } from "./logs.ts";
import { BREAK_AT, FIXED_AT, HERO_LOOP, breakTarget, focusStep, heroState, scanAt, scanPath, type HeroPhase } from "./hero-clock.ts";
import { KIT, SPRITE, spritePaths } from "./kit.ts";
import { BY_HAND, HOME_BY_HAND, PROMPT_SUMMARY, promptFor } from "./prompt.ts";
import { SETUP_STEPS } from "../landing/setup-prompt.ts";
import { snapCell, targetCell } from "./grid.ts";
import { flagKeepOut, placeSun, signKeepOut, skySun } from "./sun.ts";
import { CARRY_FROM, carrierX, exitProgress, riseOf, standingX } from "./handoff.ts";
import { compare } from "./compare.ts";
import { planAction, planPath, retentionDays, spanBlocks } from "./price-links.ts";
import { plans } from "../../../lib/pricing-plans.ts";
import { drawGround } from "./morning.ts";
import { PALE, INK, YELLOW, Px } from "./pixels.ts";
import { PLATE, boardBox, ropeCells, scanReach, scanStop, scanStopIndex, scanStops, tailCells, whereLayout } from "./where-layout.ts";
import { pebbles } from "./soil.ts";
import { PLANK_LEFT, PLANK_STUB, spriteCells } from "./plank.ts";
import { callCost, getModel } from "../../../lib/tools/models.ts";
import { productFeatureSlugs } from "../../../lib/product-features.ts";
import { integrationGuides } from "../../../lib/integration-guides.ts";
import { HOME_LINKS, KIT_LINKS } from "./links.ts";
import { STACKS, langsOf } from "./stacks.ts";
import { FOR_YOU, SCREENS, SPEND } from "./after-data.ts";
import { GROUPS, START } from "./rounds/stack-data.ts";

test("every inventory item has a square 12-cell sprite drawn only in cream and yellow", () => {
  assert.equal(new Set(KIT.map((k) => k.id)).size, KIT.length);
  for (const item of KIT) {
    assert.equal(item.sprite.length, SPRITE, `${item.id}: row count`);
    for (const row of item.sprite) assert.match(row, /^[.#y]{12}$/, `${item.id}: ${row}`);
    const { cream, yellow } = spritePaths(item.sprite);
    assert.ok(cream.length > 0 && yellow.length > 0, `${item.id} needs both colours`);
  }
});

test("the setup prompt keeps its own step numbers and gains no second numbering", () => {
  const lines = promptLines(promptFor("Cursor"));
  assert.deepEqual(lines.filter((l) => l.num).map((l) => l.num), ["1", "2", "3", "4", "5", "6", "7", "8"]);
  for (const l of lines) assert.doesNotMatch(l.text, /^\d+\.\s/, `"${l.text}" still carries a number`);
  assert.equal(lines[0].num, "");
});

test("the setup prompt keeps bare init() as the default and offers await init().ready for ES modules", () => {
  const initStep = SETUP_STEPS.find((step) => step.startsWith("Call init()")) ?? "";
  assert.ok(initStep.includes('import { init } from "@uncoil.dev/sdk"; init();'), "bare init() is the default");
  assert.ok(initStep.includes("ES module") && initStep.includes("await init().ready"), "ES modules may await ready");
  assert.ok(promptFor("Cursor").includes(initStep), "the prompt carries the step");
});

test("the setup prompt is done on the agent's own run, not on the setup check", () => {
  const at = (text: string) => SETUP_STEPS.findIndex((step) => step.includes(text));
  for (const name of ["traceAgent(", "@uncoil.trace_agent(", 'type: "tool"', "uncoilMiddleware()", "traceTools("]) assert.equal(at(name), 4, name);
  assert.ok(at("Run my agent once for real") > 4, "the agent runs after it is wrapped");
  const check = SETUP_STEPS[6];
  assert.ok(check.indexOf("runs --since") < check.indexOf("doctor"), "the check only helps when the run is missing");
  assert.match(check, /done only when the run from step 6 is there as one run/);
  assert.match(SETUP_STEPS[7], /If step 7 did not pass, say plainly that setup is not finished/);
});

test("the setup prompt covers plain fetch calls, the wait for sign-in and the hosted app", () => {
  const step = (text: string) => SETUP_STEPS.findIndex((item) => item.includes(text)) + 1;
  assert.equal(step("run it in the background"), 3);
  assert.equal(step("The SDK reads that file by itself"), 3);
  assert.equal(step("instrumentation.ts"), 4);
  assert.equal(step("await span("), 5);
  assert.equal(step("UncoilClaudeAgent"), 5);
  assert.equal(step("Model calls with plain fetch, requests or a library init() does not see"), 5);
  assert.match(SETUP_STEPS[2], /until the command ends\. Go on without a message from me only if it says it connected to a project\. If I cancelled, stop and ask me\. If the code ran out, run it again/);
  assert.match(SETUP_STEPS[4], /returns a stream made elsewhere, [^.]*the run ends before the answer does[^.]*wrap an `async function\*`/);
  assert.match(SETUP_STEPS[5], /stop the one you started\. .*one normal run are fine without asking\. Ask me first if a tool, or starting the app, could send a message, change live data or spend money beyond that/);
  const langChain = /LangChain in my own loop: [^.]*remove init\(\)[^.]*UncoilLangGraphHandler\(\)\]` or [^.]*\.langgraph_callback\(\)[^.]*\. Put no span on tools made with LangChain/;
  assert.match(SETUP_STEPS[4], langChain, "no init(), or each model call is recorded twice");
  for (const text of ["wrapGoogleGenAI(client)", "uncoil.wrap_google_genai(client)", ".finally(() => flush())", "atexit.register(uncoil.flush)"]) assert.equal(step(text), 5, text);
  assert.equal(step("where this app is hosted"), SETUP_STEPS.length);
});

test("the setup prompt checks the connection before it changes files, and keeps failed runs and keys honest", () => {
  assert.match(SETUP_STEPS[0], /Before you change any file.*fetch\('https:\/\/eu\.cloud\.uncoil\.dev'\).*Let me lift it, before you edit anything.*approve network access.*Allow eu\.cloud\.uncoil\.dev in its network settings/);
  assert.match(SETUP_STEPS.at(-1)!, /no commands for me.*If the app stayed blocked.*setup is not finished.*one line to paste/);
  assert.match(SETUP_STEPS[4], /only when an error leaves that function.*wrap that one instead, and call it inside the try/);
  assert.match(SETUP_STEPS[4], /if it has none, leave them out and never make them up/);
  assert.match(SETUP_STEPS[2], /Never ask me to paste a key in this chat/);
  assert.match(SETUP_STEPS[0], /about a certificate, try once more with NODE_USE_ENV_PROXY=1 and NODE_USE_SYSTEM_CA=1/);
  assert.match(SETUP_STEPS[1], /scripts is disabled, do not change that setting: use npm\.cmd and npx\.cmd.*\.venv\\Scripts by their path/);
});

test("the setup prompt only names CLI commands that both SDKs have", () => {
  const prompt = promptFor("Cursor");
  const tsHelp = readFileSync("packages/ts-sdk/src/cli.ts", "utf8");
  const pyMain = readFileSync("packages/python-sdk/src/uncoil/__main__.py", "utf8");
  const ts = [...prompt.matchAll(/npx "@uncoil\.dev\/sdk" ([a-z-]+)/g)].map((m) => m[1]);
  const py = [...prompt.matchAll(/`uncoil ([a-z-]+)/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(ts)], ["login", "runs", "doctor"], "JavaScript route: sign in, look for the agent's run, then check what is wrong");
  assert.deepEqual([...new Set(py)], ["login", "runs", "doctor"], "Python route: sign in, look for the agent's run, then check what is wrong");
  for (const cmd of ts) assert.match(tsHelp, new RegExp(`uncoil ${cmd} \\[`), `TypeScript CLI has no "${cmd}"`);
  for (const cmd of py) assert.ok(pyMain.includes(`("${cmd}", "`), `Python CLI has no "${cmd}"`);
});

test("every model call is priced from its tokens with the repo's price table", () => {
  const runs: [string, readonly ExampleSpan[]][] = [["run A", RUN_A], ["run B", RUN_B], ...CASES.flatMap((c): [string, readonly ExampleSpan[]][] => [[c.id, c.run], [`${c.id} fixed`, c.fix.after]])];
  for (const [name, run] of runs) {
    for (const s of run) {
      if (s.spanType !== "llm_call") {
        assert.equal(s.costUsd, 0, `${name} ${s.spanId}: only model calls cost money`);
        continue;
      }
      const model = getModel(s.modelId ?? "");
      assert.ok(model, `${name} ${s.spanId}: unknown model ${s.modelId}`);
      const expected = callCost(model, s.inputTokens ?? 0, s.outputTokens ?? 0);
      assert.ok(Math.abs(s.costUsd - expected) < 1e-9, `${name} ${s.spanId}: $${s.costUsd} but its tokens cost $${expected}`);
    }
  }
  // The figures the page quotes: $0.68 before the fix, $0.10 after, 8 model calls down to 2.
  assert.equal(totalCost(RUN_A).toFixed(2), "0.68");
  assert.equal(totalCost(RUN_B).toFixed(2), "0.10");
  assert.deepEqual([modelCalls(RUN_A), modelCalls(RUN_B)], [8, 2]);
  assert.ok(RUN_A.includes(PLAN_CALL));
});

test("the example runs nest properly and fail only where the page says", () => {
  assert.deepEqual(RUN_A.filter((s) => s.errorType).map((s) => s.name), ["refund.issue"]);
  assert.equal(RUN_B.some((s) => s.errorType), false);
  for (const run of [RUN_A, RUN_B, ...CASES.flatMap((c) => [c.run, c.fix.after])]) {
    const byId = new Map(run.map((s) => [s.spanId, s]));
    for (const s of run) {
      const parent = byId.get(s.parentSpanId);
      if (!parent) continue;
      const start = Date.parse(s.createdAt);
      const pStart = Date.parse(parent.createdAt);
      assert.ok(start >= pStart && start + s.latencyMs <= pStart + parent.latencyMs, `${s.spanId} spills out of ${parent.spanId}`);
    }
  }
});

test("every case tells one six-step run: the page's steps are the run's steps, it fails at 06 and the cause is where the page says", () => {
  assert.deepEqual(CASES.map((c) => c.id), ["empty", "loop", "timeout", "wrong"]);
  for (const c of CASES) {
    const root = c.run.find((s) => !s.parentSpanId)!;
    const top = [root, ...c.run.filter((s) => s.parentSpanId === root.spanId)];
    assert.deepEqual(c.steps.map((s) => s.name), top.map((s) => s.name), `${c.id}: steps differ from the run`);
    assert.equal(root.name, c.agent);
    assert.deepEqual(c.run.filter((s) => s.errorType).map((s) => s.spanId), [top[5].spanId], `${c.id}: fails somewhere other than step 06`);
    assert.equal(top[c.cause - 1].spanId, c.causeSpan, `${c.id}: the trace opens on another step than the cause`);
    assert.equal(c.fix.after.some((s) => s.errorType), false, `${c.id}: the fixed run still fails`);
    // A model step's note quotes its own tokens and latency.
    for (const [i, s] of c.steps.entries()) {
      const m = /^([\d,]+) tok · (\d+) ms$/.exec(s.note);
      if (m) assert.deepEqual([Number(m[1].replace(",", "")), Number(m[2])], [tokens(top[i]), top[i].latencyMs], `${c.id}: step ${i + 1} note`);
    }
  }
  // The figures the fix quotes for each case.
  assert.deepEqual(CASES.map((c) => [c.fix.before, c.fix.afterValue]), [["$0.68", "$0.10"], ["$0.60", "$0.07"], ["31.9s", "2.5s"], ["409", "200"]]);
});

test("the log tail is the same run, with the empty search as an ordinary info line", () => {
  const lines = logLines(RUN_A, "run_9f3a");
  const empty = lines.filter((l) => l.text.includes("docs.search") && l.text.includes("hits=0"));
  assert.equal(empty.length, 1);
  assert.equal(empty[0].level, "INFO");
  assert.ok(lines.filter((l) => l.level === "ERROR").every((l) => /refund|at /.test(l.text)));
  assert.equal(lines.filter((l) => l.text.startsWith("anthropic POST")).length, modelCalls(RUN_A));
  const times = lines.map((l) => l.time);
  assert.deepEqual(times, [...times].sort());
});

test("the hero fails at 06, walks back to 04, fixes it, and only then crosses", () => {
  const order: HeroPhase[] = [];
  for (let t = 0; t < HERO_LOOP; t += 0.05) {
    const { phase } = heroState(t);
    if (order.at(-1) !== phase) order.push(phase);
  }
  assert.deepEqual(order, ["walk", "fail", "trace", "mark", "repair", "cross", "goal"]);
  assert.equal(focusStep("fail", 4), 6);
  assert.equal(focusStep("mark", 4), 4);
  assert.equal(focusStep("repair", 3), 3);
  assert.equal(scanAt({ phase: "trace", local: 0 }), 0);
  assert.equal(scanAt({ phase: "trace", local: 1 }), 1);
  assert.ok(scanAt({ phase: "trace", local: 0.5 }) > 0 && scanAt({ phase: "trace", local: 0.5 }) < 1);
});

test("when step 06 is its own cause the scan reads back, finds nothing and comes home to 06", () => {
  const path = Array.from({ length: 101 }, (_, i) => scanPath({ phase: "trace", local: i / 100 }, true));
  const far = path.indexOf(Math.max(...path));
  assert.ok(path[far] > 0.99, "it reaches the furthest step");
  assert.ok(far > 0 && far < 100);
  path.slice(1, far + 1).forEach((v, i) => assert.ok(v >= path[i], "it turns back early"));
  path.slice(far + 1).forEach((v, i) => assert.ok(v <= path[far + i], "it heads out again"));
  assert.ok(path[100] < 1e-9);
  assert.equal(scanPath({ phase: "mark", local: 0.5 }, true), 0);
  assert.equal(scanPath({ phase: "mark", local: 0.5 }, false), 1);
});

test("breaking the hero step hurries to the next failure and never interrupts one in progress", () => {
  assert.equal(heroState(breakTarget(0.5)).phase, "fail");
  assert.equal(breakTarget(0.5), BREAK_AT);
  assert.equal(breakTarget(BREAK_AT + 0.5), -1);
  const late = FIXED_AT + 0.3;
  assert.ok(Math.abs(breakTarget(late) - (HERO_LOOP + BREAK_AT)) < 1e-9);
  assert.equal(heroState(breakTarget(late) + 0.001).phase, "fail");
});

test("a page cell always covers a whole number of device pixels", () => {
  for (const dpr of [1, 1.25, 1.5, 2, 2.625, 3]) {
    for (const w of [390, 768, 1440]) {
      const cell = snapCell(targetCell(w), dpr);
      assert.ok(Math.abs(cell * dpr - Math.round(cell * dpr)) < 1e-9, `dpr ${dpr}, width ${w}: ${cell}`);
      assert.ok(Math.abs(cell - targetCell(w)) <= 0.5 / dpr + 1e-9);
    }
  }
  assert.equal(snapCell(6, 1.25), 6.4);
});

test("the trace figure keeps its plates apart, its boards on screen and its rope unbroken until the snap", () => {
  for (const [cols, vertical] of [[137, false], [213, false], [87, true]] as const) {
    const l = whereLayout(cols, vertical);
    for (let i = 0; i < 6; i++) {
      const b = boardBox(l, i);
      assert.ok(b.x >= 0 && b.x + b.w <= cols && b.y >= 0 && b.y + b.h <= l.rows, `${cols}: board ${i + 1} off the figure`);
      if (i) {
        const [p, q] = [l.centers[i - 1], l.centers[i]];
        assert.ok(Math.abs(p.x - q.x) > PLATE || Math.abs(p.y - q.y) > PLATE, `${cols}: plates ${i} and ${i + 1} overlap`);
      }
    }
    const { cells, snap } = ropeCells(l);
    assert.ok(snap > 0 && snap < cells.length);
    for (let k = 1; k < cells.length; k++) {
      const gap = Math.max(Math.abs(cells[k][0] - cells[k - 1][0]), Math.abs(cells[k][1] - cells[k - 1][1]));
      assert.equal(gap, 1, `${cols}: the rope jumps at cell ${k}`);
    }
  }
});

test("pebbles in the soil keep clear of the chasm", () => {
  const gap = [100, 136] as const;
  const cells = pebbles(240, 150, 110, [gap]);
  assert.ok(cells.length > 10);
  for (const [x, y] of cells) {
    assert.ok(x < gap[0] - 6 || x >= gap[1] + 6, `pebble at ${x},${y} sits on the chasm edge`);
    assert.ok(y > 110 + 4);
  }
});

test("the snapped plank hangs at an angle, so it never reads as a post", () => {
  for (const rows of [PLANK_LEFT.at(-1)!, PLANK_STUB]) {
    const cells = spriteCells(rows);
    // Every row starts further right than the one above it, or level with it.
    const starts = rows.map((row) => row.search(/[^.]/));
    starts.slice(1).forEach((x, i) => assert.ok(x >= starts[i], `row ${i + 1} steps back left`));
    // No column is filled for more than three rows in a row.
    for (let x = 0; x < rows[0].length; x++) {
      const run = cells.filter(([cx]) => cx === x).length;
      assert.ok(run <= 3, `column ${x} is a post of ${run} cells`);
    }
  }
  // It hangs lower than the flat plank and is wider than it is a post.
  const hanging = PLANK_LEFT.at(-1)!;
  assert.ok(hanging.length > 3 && hanging[0].length >= 5);
});

test("the loose rope end under step 06 hangs down on phones instead of curling sideways", () => {
  const l = whereLayout(80, true);
  const c = l.centers[5];
  const tail = tailCells(l);
  // It starts under the plate, only ever goes down, and stays within a cell of the plate's middle.
  assert.ok(tail.every(([, y]) => y > c.y + (PLATE >> 1)));
  tail.slice(1).forEach(([, y], i) => assert.ok(y >= tail[i][1], "the tail climbs back up"));
  assert.ok(tail.every(([x]) => Math.abs(x - c.x) <= 1));
  // It stays clear of step 06's number board, which sits to the right of the plate.
  const b = boardBox(l, 5);
  assert.ok(tail.every(([x]) => x < b.x));
  // And it fits inside the figure.
  assert.ok(tail.every(([, y]) => y < l.rows));
});

test("the scan frame only ever sits on a step, walking back from 06 to each case's cause", () => {
  const visits = (cause: number) => {
    const seen: number[] = [];
    for (let i = 0; i <= 100; i++) {
      const at = scanStop(i / 100, cause);
      if (seen.at(-1) !== at) seen.push(at);
    }
    return seen;
  };
  assert.deepEqual(visits(4), [5, 4, 3]);
  assert.deepEqual(visits(3), [5, 4, 3, 2]);
  assert.deepEqual(visits(5), [5, 4]);
  // Step 06 as its own cause: back to 04, nothing there, home to 06.
  assert.deepEqual(visits(6), [5, 4, 3, 5]);
  for (const c of CASES) assert.equal(scanStop(0.92, c.cause), c.cause - 1, `${c.id}: the frame ends off the cause`);
  assert.equal(scanReach(0.92, 4), 1);
  assert.equal(scanReach(0, 6), 0);
});

test("the scan frame fits inside the figure on every step it visits", () => {
  for (const vertical of [true, false]) {
    const l = whereLayout(vertical ? 80 : 240, vertical);
    for (const i of [2, 3, 4, 5]) {
      const c = l.centers[i];
      const b = boardBox(l, i);
      const half = PLATE >> 1;
      assert.ok(Math.min(c.x - half, b.x) - 3 >= 0, `left edge, step ${i + 1}`);
      assert.ok(Math.min(c.y - half, b.y) - 3 >= 0, `top edge, step ${i + 1}`);
      assert.ok(Math.max(c.y + half, b.y + b.h - 1) + 3 < l.rows, `bottom edge, step ${i + 1}`);
    }
  }
});

// ── What the page says about each example case ──────────────────────────────────────────────

/** Step numbers a line names: "step 4", "steps 02 to 05", "06 · llm.chat". */
const named = (text: string) => [...text.matchAll(/\bsteps?\s+0?(\d)(?:\s+to\s+0?(\d))?|\b0(\d)\b/gi)].flatMap((m) => [m[1], m[2], m[3]].filter(Boolean).map(Number));

test("a fixed run has no error output, and no leftover empty result", () => {
  for (const c of CASES) {
    for (const s of c.fix.after) {
      assert.doesNotMatch(s.detail.output, /error|fail|refus|\b[45]\d\d\b|\[\s?\]|timed out/i, `${c.id} fixed ${s.spanId}: ${s.detail.output}`);
      assert.equal(s.errorType, undefined);
    }
  }
});

test("the copy only names steps that exist in the run it describes", () => {
  for (const c of CASES) {
    const before = topSteps(c.run).length;
    const after = topSteps(c.fix.after).length;
    for (const line of [c.brokeAt, ...c.reading, c.shows, c.fix.answer]) for (const n of named(line)) assert.ok(n <= before, `${c.id}: "${line}" names step ${n} of ${before}`);
    for (const n of named(c.fix.passes)) assert.ok(n <= after, `${c.id}: "${c.fix.passes}" names step ${n} but the fixed run has ${after}`);
    assert.doesNotMatch(c.fix.passes, /step 0?6/i, `${c.id}: the fixed run is ${after} steps`);
    assert.equal(c.fix.metric.includes("Step"), false, `${c.id}: name the tool, not a step number`);
  }
});

test("every scan stop has its own caption, and the caption names the step the frame is on", () => {
  for (const c of CASES) {
    const stops = scanStops(c.cause);
    assert.equal(c.reading.length, stops.length, `${c.id}: one caption per stop`);
    stops.forEach((stop, i) => {
      assert.match(c.reading[i], new RegExp(`^${String(stop + 1).padStart(2, "0")} · `), `${c.id}: caption ${i} is about another step`);
      assert.ok(c.reading[i].includes(c.steps[stop].name.split(" ")[0]), `${c.id}: caption ${i} does not name ${c.steps[stop].name}`);
    });
    for (let k = 0; k <= 100; k++) assert.equal(stops[scanStopIndex(k / 100, c.cause)], scanStop(k / 100, c.cause));
    assert.equal(scanStopIndex(0.92, c.cause), stops.length - 1);
  }
});

test("when step 06 is the cause, the copy walks the steps the frame visits", () => {
  const c = CASES.find((x) => x.cause === 6)!;
  assert.deepEqual(scanStops(6), [5, 4, 3, 5]);
  assert.doesNotMatch(c.reading.join(" "), /05 to 01/);
  assert.match(c.fix.answer, /idempotency/i);
  assert.doesNotMatch(c.causeShort + c.shows + c.fix.answer, /no timeout set|had no timeout/i, "the call timed out after the client's default");
});

test("the wrong-tool case names the pick as its cause, the same step everywhere", () => {
  const c = CASES.find((x) => x.id === "wrong")!;
  assert.equal(c.cause, 4);
  assert.equal(c.causeSpan, "w-pick");
  assert.equal(c.brokeAt, "step 4.");
  assert.notEqual(c.runId.replace("run_", ""), "7730", "the run id is not the order id");
  assert.notEqual(c.fix.afterId.replace("run_", ""), "7731");
});

test("the empty-search failure is causal: the guessed refund is refused for the window it missed", () => {
  const c = CASES.find((x) => x.id === "empty")!;
  const fail = c.run.find((s) => s.errorType)!;
  assert.match(fail.errorMessage!, /^422/);
  assert.match(fail.detail.output, /refund window/);
  assert.doesNotMatch(c.reading.join(" ") + c.failShort + c.fix.answer, /502/);
});

test("the log tail is the run as the app would log it: no annotations, no invented fields", () => {
  for (const c of CASES) {
    for (const l of logLines(c.run, c.runId)) {
      assert.doesNotMatch(l.text, / · /, `${c.id}: "${l.text}" carries an annotation`);
      assert.doesNotMatch(l.text, /channel=/);
      assert.equal((l.text.match(/\(/g) ?? []).length, (l.text.match(/\)/g) ?? []).length, `${c.id}: unbalanced "${l.text}"`);
    }
  }
});

test("the fixed loop run drafts with its sources, and the post-fix step counts are the real ones", () => {
  const loop = CASES.find((x) => x.id === "loop")!;
  const draft = loop.fix.after.find((s) => s.spanId === "lb-draft")!;
  assert.doesNotMatch(draft.detail.output, /"sources": \[\]/);
  assert.deepEqual(CASES.map((c) => topSteps(c.fix.after).length), [5, 5, 6, 5]);
  assert.equal(topSteps(CASES[0].run).length, 6);
});

test("the sun is placed clear of every post and pole at any width, shrinking only when it has to", () => {
  for (let w = 90; w <= 450; w += 3) {
    const posts: [number, number][] = [[Math.round(w * 0.58) + 11, Math.round(w * 0.58) + 37], [Math.round(w * 0.93) - 1, Math.round(w * 0.93) + 12]];
    const r0 = Math.min(Math.round(w * 0.11), 26);
    const sun = placeSun(w, r0, posts, w * 0.8);
    if (!sun) continue;
    assert.ok(sun.cx - sun.r >= 0 && sun.cx + sun.r < w, `${w}: the sun leaves the screen`);
    for (const [a, b] of posts) assert.ok(sun.cx + sun.r + 3 <= a || sun.cx - sun.r - 3 >= b, `${w}: a post crosses the sun (${sun.cx}±${sun.r} vs ${a}-${b})`);
    if (sun.r < r0) assert.equal(placeSun(w, sun.r + 1, posts, w * 0.8), null, `${w}: a larger sun would have fitted`);
  }
  // 1440 wide (240 cells): the sun keeps off the gantry and the flag, in the gap between them.
  const sun = placeSun(240, 26, [[0, 108], [150, 176], [222, 235]], 192)!;
  assert.ok(sun.r >= 18 && sun.cx > 176 && sun.cx < 222);
});

test("the cause plate's board hangs below it, so the robot standing on it covers nothing", () => {
  for (const c of CASES) {
    for (const [cols, vertical] of [[240, false], [137, false], [87, true]] as const) {
      const l = whereLayout(cols, vertical, c.cause);
      assert.equal(l.above[c.cause - 1], false, `${c.id}: the cause's board is above its plate`);
      l.above.slice(1).forEach((a, i) => assert.notEqual(a, l.above[i], `${c.id}: neighbouring boards on the same side`));
      if (!vertical) {
        const b = boardBox(l, c.cause - 1);
        assert.ok(b.y > l.centers[c.cause - 1].y, "the board is under the plate");
        // Room above the plate for the 13-row robot, its landing hop and the frame's rim.
        assert.ok(l.centers[c.cause - 1].y - (PLATE >> 1) - 2 - 13 >= 0, `${c.id}: no room above the cause plate`);
      }
    }
  }
});

test("the morning strips draw only ink and first light, and the light is gone when asked for none", () => {
  for (const spec of [{ glow: 0.9, hills: 0.35, stones: true }, { glow: 0.45, hills: 0.6 }, { glow: 0, hills: 0.6 }, { glow: 0.45, hills: 0.8, pines: true, sun: true }]) {
    const px = new Px(120, 11);
    drawGround(px, spec);
    const [ink, pale, yellow] = [INK >>> 0, PALE >>> 0, YELLOW >>> 0];
    const colours = new Set(px.buf);
    for (const c of colours) assert.ok(c === 0 || c === ink || c === pale || (spec.sun && c === yellow), `unexpected colour ${c}`);
    assert.equal(colours.has(pale), spec.glow > 0, `glow ${spec.glow}`);
    // The ground line is two solid ink rows along the whole strip.
    const h = px.h;
    for (let x = 0; x < 120; x++) assert.equal(px.buf[(h - 2) * 120 + x] === ink && px.buf[(h - 1) * 120 + x] === ink, true);
    assert.equal(colours.has(yellow), Boolean(spec.sun), "the sun is yellow and drawn only when asked for");
  }
});

test("the sun keeps at least four cells clear of the flag and its pole at every width from 360 to 2560 px", () => {
  const CLOTH = 10;
  for (const [goalAt, label] of [[0.93, "hero"], [0.8, "closing"], [0.86, "closing, narrow"]] as const) {
    for (let vw = 360; vw <= 2560; vw += 8) {
      const cell = targetCell(vw);
      const w = Math.ceil(vw / cell);
      const frac = label === "hero" ? goalAt : w < 140 ? 0.86 : 0.8;
      if (label === "closing, narrow" ? w >= 140 : label === "closing" && w < 140) continue;
      const goal = Math.round(w * frac);
      const r0 = Math.min(Math.round(w * 0.11), 30);
      // The hero's gantry sign hangs from plankX to the post at gap1; the sun keeps clear of it too.
      const gap0 = Math.round(w * (w < 200 ? 0.62 : 0.58));
      const [plankX, gap1] = [gap0 + 12, gap0 + 36];
      const posts = label === "hero" ? [signKeepOut(plankX, gap1), flagKeepOut(goal)] : [flagKeepOut(goal)];
      const sun = placeSun(w, r0, posts, w * 0.8);
      assert.ok(sun, `${vw}px: no place for the sun`);
      if (label === "hero") {
        // Empty cells between the disc and the sign's outline, its arm and its post.
        const signGap = sun.cx + sun.r < plankX - 1 ? plankX - 1 - (sun.cx + sun.r) - 1 : sun.cx - sun.r - (gap1 + 1) - 1;
        assert.ok(signGap >= 4, `${vw}px: only ${signGap} cells between the sun and the sign`);
      }
      const left = sun.cx - sun.r;
      const right = sun.cx + sun.r;
      assert.ok(left >= 0 && right < w, `${vw}px: the sun leaves the screen`);
      const gap = right < goal ? goal - right : left - (goal + CLOTH);
      assert.ok(gap >= 4, `${vw}px ${label}: only ${gap} cells between the sun and the flag`);
    }
  }
});

test("one robot at a time: the one under the trace board has left before the carrier walks on", () => {
  const w = 240;
  assert.equal(standingX(40, w, 0), 40, "it stands still until the strip scrolls in");
  for (let i = 0; i <= 1000; i++) {
    const rise = i / 1000;
    const carrier = carrierX(w, rise);
    // The standing robot spans 7 cells either side of its centre, outline included.
    const standing = standingX(40, w, rise) - 7 < w;
    assert.ok(!(standing && carrier !== null), `rise ${rise}: both robots are in the scene`);
  }
  assert.ok(exitProgress(CARRY_FROM) === 1 && carrierX(w, CARRY_FROM - 0.001) === null);
  assert.ok(carrierX(w, CARRY_FROM)! <= -5 && carrierX(w, 1)! > w, "the carrier crosses the whole strip");
  // The rise is 0 as the strip's top meets the bottom of the screen and 1 as its bottom leaves the top.
  assert.equal(riseOf(900, 204, 900), 0);
  assert.equal(riseOf(-204, 204, 900), 1);
});

test("the Compare line counts the differing rows of the two runs it shows, in every case", () => {
  for (const c of CASES) {
    const { rows, differ, ta, tb } = compare(c);
    const matched = rows.filter((r) => r.a && r.b).length;
    assert.equal(rows.length, c.run.length + c.fix.after.length - matched, `${c.id}: rows are not the two runs lined up`);
    assert.equal(differ, rows.filter((r) => r.kind === "onlyA" || r.kind === "onlyB" || r.kind === "changed").length);
    assert.ok(differ >= Math.abs(c.run.length - c.fix.after.length), `${c.id}: fewer differing rows than steps added or removed`);
    assert.equal(ta.steps, c.run.length);
    assert.equal(tb.steps, c.fix.after.length);
  }
});

test("the fix label never contradicts the headline number: the retries are part of the run's total", () => {
  for (const c of CASES.filter((k) => /^\d+ retries/.test(k.fix.why))) {
    const part = Number(/\$(\d+\.\d+)/.exec(c.fix.why)![1]);
    const total = Number(c.fix.before.slice(1));
    assert.ok(part <= total + 1e-9, `${c.id}: ${c.fix.why} is more than ${c.fix.before}`);
    assert.match(c.fix.why, /of it$/, `${c.id}: the label must say it is part of the total`);
  }
});

test("a sky sun between the copy and the flag never touches either, and gives way when the gap is too small", () => {
  for (let copyEnd = 100; copyEnd < 160; copyEnd += 3) {
    const flagTop = 150;
    const sun = skySun(copyEnd, flagTop, 10);
    if (!sun) {
      assert.ok(flagTop - 4 - (copyEnd + 3) < 10, `copy ends at ${copyEnd}: a sun of 5 would have fitted`);
      continue;
    }
    assert.ok(sun.cy - sun.r >= copyEnd + 3 && sun.cy + sun.r <= flagTop - 4, `copy ends at ${copyEnd}: the sun leaves the gap`);
    assert.ok(sun.r <= 10 && sun.r >= 5);
  }
});

test("every plan on the price strip leads somewhere: Free to sign-up, paid plans to their own monthly checkout", () => {
  const paths = plans.map((plan) => planPath(plan.id));
  assert.equal(paths[0], "/sign-up");
  assert.equal(new Set(paths).size, plans.length);
  for (const plan of plans.filter((p) => p.id !== "free")) {
    assert.match(planPath(plan.id), new RegExp(`plan=${plan.id}&interval=monthly$`));
    assert.equal(planAction(plan), `Choose ${plan.name}`);
  }
  assert.equal(planAction(plans[0]), "Start free");
});

test("every link the homepage sections end on leads to a page that exists", () => {
  const guide = readFileSync("public/llms.txt", "utf8");
  const features: readonly string[] = productFeatureSlugs;
  for (const href of HOME_LINKS) {
    const [, area, slug] = href.split("/");
    if (!slug) assert.ok(existsSync(`src/app/(frontend)/${area}/page.tsx`), `${href}: no such page`);
    else if (area === "product") assert.ok(features.includes(slug), `${href}: not a feature page`);
    else if (area === "integrations") assert.ok(integrationGuides.some((g) => g.slug === slug), `${href}: not an integration guide`);
    else if (area === "tools") assert.ok(existsSync(`src/app/(frontend)/tools/${slug.split("#")[0]}/page.tsx`), `${href}: no such tool`);
    else if (area === "docs") assert.ok(guide.includes(`https://www.uncoil.dev${href})`), `${href}: not a listed docs page`);
    else assert.fail(`${href}: unknown area`);
  }
  for (const id of Object.keys(KIT_LINKS)) assert.ok(KIT.some((k) => k.id === id), `${id}: not an inventory item`);
});

test("every works-with name opens a real setup page, once, and the start code uses only README calls", () => {
  const guide = readFileSync("public/llms.txt", "utf8");
  const pages = readFileSync("src/lib/seo-pages.ts", "utf8") + readFileSync("src/lib/integration-guides.ts", "utf8");
  const names = GROUPS.flatMap((g) => g.tools.map((t) => t.name));
  assert.equal(new Set(names).size, names.length, "a name is listed twice");
  for (const g of GROUPS) {
    for (const t of [...g.tools, ...(g.more ? [{ name: "more", href: g.more }] : [])]) {
      const [, area, slug] = t.href.split("/");
      if (!slug) assert.ok(existsSync(`src/app/(frontend)/${area}/page.tsx`), `${t.name}: ${t.href} is not a page`);
      else if (area === "integrations") assert.ok(pages.includes(`slug: "${slug}"`), `${t.name}: ${t.href} is not an integration page`);
      else if (area === "docs") assert.ok(guide.includes(`https://www.uncoil.dev${t.href})`), `${t.name}: ${t.href} is not a listed docs page`);
      else assert.fail(`${t.href}: unknown area`);
    }
  }
  const readme = { TypeScript: readFileSync("packages/ts-sdk/README.md", "utf8"), Python: readFileSync("packages/python-sdk/README.md", "utf8") };
  for (const s of START) {
    assert.ok(readme[s.lang].includes(s.install), `${s.lang}: install line is not in the README`);
    for (const line of s.code.split("\n")) assert.ok(readme[s.lang].includes(line), `${s.lang}: ${line} is not in the README`);
  }
});

test("every stack's code uses only calls the SDK READMEs document, and links to a real setup page", () => {
  const readme = { ts: readFileSync("packages/ts-sdk/README.md", "utf8"), py: readFileSync("packages/python-sdk/README.md", "utf8") };
  assert.equal(new Set(STACKS.map((s) => s.id)).size, STACKS.length);
  for (const s of STACKS) {
    assert.ok(langsOf(s).length > 0, `${s.id}: no code`);
    assert.ok(HOME_LINKS.includes(s.href), `${s.id}: ${s.href} is not a checked homepage link`);
    const imported = /import \{([^}]+)\} from "@uncoil\.dev\/sdk"/.exec(s.code.ts ?? "")?.[1].split(",").map((n) => n.trim()) ?? [];
    for (const name of imported) assert.ok(readme.ts.includes(name), `${s.id}: ${name} is not in the TypeScript README`);
    for (const [call] of (s.code.py ?? "").matchAll(/uncoil\.\w+\(/g)) assert.ok(readme.py.includes(call), `${s.id}: ${call} is not in the Python README`);
  }
});

test("the fit check quotes the real plan prices and retention, and every screen links to a checked page", () => {
  for (const p of plans) assert.ok(FOR_YOU.some((l) => l.includes(`$${p.monthly}`)), `${p.name}: price missing`);
  // Hosting regions change over time, so the fit check never names one.
  for (const l of FOR_YOU) assert.doesNotMatch(l, /region|residency|\bEU\b|United States/i);
  for (const s of SCREENS) assert.ok(HOME_LINKS.includes(s.href), `${s.id}: ${s.href} is not a checked homepage link`);
  assert.equal(SPEND.filter((v) => v === Math.max(...SPEND)).length, 1, "one day stands out");
});

test("the hero's sparks name one failed step in red and its fix prompt in yellow, without step numbers", () => {
  for (const c of CASES) {
    const tags = sparkTags(c);
    const red = tags.filter((t) => t.color === "#ff4d3d");
    const yellow = tags.filter((t) => t.color === "#f4d44d");
    assert.equal(red.length, 1, `${c.id}: one failure`);
    assert.equal(yellow.length, 1, `${c.id}: one fix prompt`);
    assert.match(red[0].text, new RegExp(`^${c.steps[5].name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} · `));
    assert.match(yellow[0].text, /^fix prompt/);
    for (const t of tags) assert.doesNotMatch(t.text, /\b0[1-6]\b/, `${c.id}: no step numbers in the hero`);
  }
});

test("the price section draws each plan's allowance: more spans fill more blocks, and the day strip keeps the plan's days", () => {
  const blocks = plans.map((p) => spanBlocks(p.spanLimit));
  for (let i = 1; i < blocks.length; i++) assert.ok(blocks[i] > blocks[i - 1], `${plans[i].name} should fill more blocks than ${plans[i - 1].name}`);
  assert.equal(blocks.at(-1), 12);
  assert.ok(blocks[0] >= 1);
  assert.deepEqual(plans.map(retentionDays), [30, 90, 90]);
  for (const p of plans) assert.ok(retentionDays(p) <= 90, `${p.name} keeps more days than the strip shows`);
});

test("the by-hand TypeScript code points Next.js apps to their guide in one line that fits a phone", () => {
  const code = (id: string) => BY_HAND.find((b) => b.id === id)!.code;
  const lines = code("ts").split("\n").filter((l) => l.includes("Next.js"));
  assert.equal(lines.length, 1);
  assert.match(lines[0], /uncoil\.dev\/integrations\/nextjs$/);
  assert.ok(lines[0].length <= 44, `${lines[0].length} characters`);
  assert.doesNotMatch(code("py"), /Next\.js/);
});

test("the by-hand code marks the agent and its tools, so one question is one run", () => {
  assert.match(HOME_BY_HAND.py, /^uncoil\.init\(\)[\s\S]*^@uncoil\.observe\(type="tool"\)\ndef [\s\S]*^@uncoil\.trace_agent\(name="my-agent"\)\ndef /m);
  assert.match(HOME_BY_HAND.ts, /^await init\(\)\.ready;[\s\S]*= observe\([^\n]*\{ type: "tool" \}\);\n[^\n]*= traceAgent\([^\n]*\{ name: "my-agent" \}\);/m);
});

test("the setup box stays short: a few summary lines and by-hand code of at most nine lines", () => {
  assert.ok(PROMPT_SUMMARY.length <= 4);
  for (const line of PROMPT_SUMMARY) assert.ok(line.length <= 44, line);
  for (const code of Object.values(HOME_BY_HAND)) assert.ok(code.split("\n").length <= 9);
  assert.match(HOME_BY_HAND.ts, /\/\/ Next\.js\? uncoil\.dev\/integrations\/nextjs$/);
});
