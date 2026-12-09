"""Eval runner: runs a task over test cases, scores each output, and fails CI on a low pass rate or on regressions against a baseline."""

import asyncio
import inspect
import json
import math
import os
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from typing import Any, Callable, Dict, Iterable, List, Optional

Scorer = Callable[..., Any]


def exact_match(input: Any, output: Any, expected: Any) -> bool:
    """1 when the output equals the expected value (strings compared trimmed)."""
    if isinstance(output, str) and isinstance(expected, str):
        return output.strip() == expected.strip()
    return output == expected


def includes(input: Any, output: Any, expected: Any) -> bool:
    """1 when the output text contains the expected text, ignoring case; 0 when the case has no expected value."""
    return expected is not None and str(expected).lower() in str("" if output is None else output).lower()


def _resolve(value: Any) -> Any:
    if not inspect.iscoroutine(value):
        return value
    try:
        asyncio.get_running_loop()
    except RuntimeError:
        return asyncio.run(value)
    # Called from inside an event loop (notebooks, async tests): finish the coroutine on its own loop in a worker thread.
    with ThreadPoolExecutor(1) as pool:
        return pool.submit(asyncio.run, value).result()


def _to_score(value: Any) -> float:
    if isinstance(value, bool):
        return float(value)
    try:
        number = float(value)
    except (TypeError, ValueError):
        return 0.0
    return 0.0 if math.isnan(number) else max(0.0, min(1.0, number))


def _baseline_passes(path: str) -> set:
    if not os.path.exists(path):
        print(f"Uncoil Warning: baseline file {path} was not found, so no regressions are checked.", file=sys.stderr)
        return set()
    with open(path, encoding="utf-8") as handle:
        body = json.load(handle)
    return {c["name"] for c in body.get("cases", []) if c.get("passed")}


def Eval(name: str, data: Any, task: Callable[[Any], Any], scores: List[Scorer], threshold: float = 1.0,
         min_pass_rate: float = 1.0, baseline: Optional[str] = None, out: Optional[str] = None, trace: bool = True,
         quiet: bool = False, exit_on_fail: bool = True) -> Dict[str, Any]:
    """Run the eval and return its report. Each case is a dict with `input` and optional `name`, `expected`, `metadata`.
    A scorer is called as scorer(input=..., output=..., expected=...) and returns 0 to 1 or a bool. A case passes when
    every score is at least `threshold`. When the pass rate is under `min_pass_rate` or a case that passed in `baseline`
    fails now, the eval fails and, with `exit_on_fail`, exits with code 1 so the CI step fails."""
    if not scores:
        raise ValueError("Eval needs at least one scorer in `scores`.")
    cases: List[Dict[str, Any]] = list(_resolve(data()) if callable(data) else data)
    names = [c.get("name") or f"case {i + 1}" for i, c in enumerate(cases)]
    duplicate = next((n for i, n in enumerate(names) if n in names[:i]), None)
    if duplicate:
        raise ValueError(f'Eval case names must be unique; "{duplicate}" is used twice.')
    before = _baseline_passes(baseline) if baseline else set()

    from . import span

    results = []
    for case_name, case in zip(names, cases):
        started = time.monotonic()
        result: Dict[str, Any] = {"name": case_name, "passed": False, "scores": {}}
        try:
            if trace:
                with span(f"eval: {name}", type="agent", input=case.get("input"), metadata={"eval": name, "evalCase": case_name}, root=True) as step:
                    output = _resolve(task(case.get("input")))
                    step.set_output(output)
            else:
                output = _resolve(task(case.get("input")))
            result["output"] = output
            for i, scorer in enumerate(scores):
                key = getattr(scorer, "__name__", "")
                key = key if key and key != "<lambda>" else f"score{i + 1}"
                result["scores"][key] = _to_score(_resolve(scorer(input=case.get("input"), output=output, expected=case.get("expected"))))
            result["passed"] = all(s >= threshold for s in result["scores"].values())
        except Exception as error:  # a failing task or scorer fails only its own case
            result["error"] = str(error)
        result["durationMs"] = round((time.monotonic() - started) * 1000)
        results.append(result)

    pass_rate = sum(1 for r in results if r["passed"]) / len(results) if results else 0.0
    regressions = [r["name"] for r in results if not r["passed"] and r["name"] in before]
    report = {"name": name, "cases": results, "passRate": pass_rate, "regressions": regressions,
              "pass": bool(results) and pass_rate >= min_pass_rate and not regressions}
    if out:
        with open(out, "w", encoding="utf-8") as handle:
            json.dump(report, handle, indent=2, default=str)
    if not quiet:
        print(format_eval(report))
    if not report["pass"] and exit_on_fail:
        raise SystemExit(1)
    return report


def format_eval(report: Dict[str, Any]) -> str:
    """A PASS or FAIL line with the pass rate, then one line per failing case."""
    cases: Iterable[Dict[str, Any]] = report["cases"]
    passed = sum(1 for c in cases if c["passed"])
    lines = [f"{'PASS' if report['pass'] else 'FAIL'}  {report['name']}: {passed} of {len(report['cases'])} cases passed ({report['passRate'] * 100:.1f}%)"]
    for c in report["cases"]:
        if c["passed"]:
            continue
        detail = f"error: {c['error']}" if "error" in c else ", ".join(f"{k} {v:g}" for k, v in c["scores"].items())
        lines.append(f"  - {c['name']}{' (passed before)' if c['name'] in report['regressions'] else ''}: {detail}")
    return "\n".join(lines)
