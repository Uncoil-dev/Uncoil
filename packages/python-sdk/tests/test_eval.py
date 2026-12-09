import json

import pytest

from uncoil import Eval, exact_match, includes

DATA = [
    {"name": "capital", "input": "capital of France", "expected": "Paris"},
    {"name": "sum", "input": "2+2", "expected": "4"},
]
ANSWERS = {"capital of France": "Paris", "2+2": "5"}


def test_scores_every_case_and_exits_1_when_pass_rate_is_too_low():
    with pytest.raises(SystemExit) as stopped:
        Eval("qa", data=DATA, task=ANSWERS.get, scores=[exact_match], trace=False, quiet=True)
    assert stopped.value.code == 1


def test_thrown_task_is_a_failed_case_with_its_error():
    def task(question):
        if question == "2+2":
            raise RuntimeError("model timeout")
        return "Paris"

    report = Eval("qa", data=DATA, task=task, scores=[exact_match], min_pass_rate=0, trace=False, quiet=True)
    assert [(c["name"], c["passed"]) for c in report["cases"]] == [("capital", True), ("sum", False)]
    assert report["cases"][1]["error"] == "model timeout"
    assert report["pass"] is True


def test_case_that_passed_in_baseline_fails_and_results_file_is_written(tmp_path):
    baseline = tmp_path / "main.json"
    baseline.write_text(json.dumps({"cases": [{"name": "capital", "passed": True}, {"name": "sum", "passed": True}]}))
    out = tmp_path / "pr.json"
    report = Eval("qa", data=DATA, task=ANSWERS.get, scores=[includes], min_pass_rate=0, baseline=str(baseline),
                  out=str(out), exit_on_fail=False, trace=False, quiet=True)
    assert report["regressions"] == ["sum"]
    assert report["pass"] is False
    written = json.loads(out.read_text())
    assert [(c["name"], c["passed"], c["scores"]) for c in written["cases"]] == [("capital", True, {"includes": 1.0}), ("sum", False, {"includes": 0.0})]


def test_numeric_scores_pass_at_threshold_and_async_tasks_are_awaited():
    async def task(value):
        return value

    def score(input, output, expected):
        return 0.8 if output == "a" else float("nan")

    report = Eval("qa", data=[{"input": "a"}, {"input": "b"}], task=task, scores=[score], threshold=0.7,
                  min_pass_rate=0, trace=False, quiet=True)
    assert [(c["name"], c["passed"]) for c in report["cases"]] == [("case 1", True), ("case 2", False)]


def test_refuses_no_scorers_or_duplicate_case_names():
    with pytest.raises(ValueError, match="at least one scorer"):
        Eval("qa", data=DATA, task=str, scores=[], trace=False, quiet=True)
    with pytest.raises(ValueError, match='"capital" is used twice'):
        Eval("qa", data=[DATA[0], DATA[0]], task=str, scores=[exact_match], trace=False, quiet=True)


def test_async_task_runs_when_called_inside_an_event_loop():
    import asyncio

    async def task(value):
        return value

    async def main():
        return Eval("qa", data=[{"input": "x", "expected": "x"}], task=task, scores=[exact_match], trace=False, quiet=True)

    assert asyncio.run(main())["pass"] is True
