import json

import pytest

from uncoil import report
from uncoil.__main__ import main

KEY = "uncoil_sk_live_xxxxxxxxxxxx"
RUN = {"runId": "run_9", "name": "checkout", "status": "failed", "durationMs": 2400, "spanCount": 4, "totalCostUsd": 0.0123, "firstError": "boom"}
FAILURE = {"stepId": "s3", "stepName": "charge_card", "stepType": "tool", "stepIndex": 2, "errorType": "TimeoutError",
           "errorMessage": "timed out", "parentChain": ["agent"], "knownFix": "Raise the tool timeout."}
SPANS = {"spans": [{"spanId": "s1", "errorType": None, "input": "no", "output": "no"},
                   {"spanId": "s3", "errorType": "TimeoutError", "input": "x" * 3000, "output": "has ``` fence"}]}


@pytest.fixture
def api(monkeypatch):
    seen = []

    def fake_get(url, key, timeout):
        seen.append(url)
        if "/spans" in url:
            return 200, json.dumps(SPANS)
        return 200, json.dumps({"run": RUN, "failure": FAILURE})

    monkeypatch.setattr(report, "_get", fake_get)
    for name in ("UNCOIL_HOST", "UNCOIL_REGION", "UNCOIL_PROJECT_ID"):
        monkeypatch.delenv(name, raising=False)
    return seen


def test_failed_run_report_has_step_error_and_fix_but_no_payload(api, capsys):
    assert main(["report", "run_9", "--key", KEY, "--host", "https://h.test"]) == 0
    out = capsys.readouterr().out
    assert "# Postmortem: checkout" in out and "[run_9](https://h.test/dashboard)" in out
    assert "Step 3 (tool): `agent › charge_card`" in out and "TimeoutError\ntimed out" in out
    assert "## Known fix\n\nRaise the tool timeout." in out
    assert "Failing step input" not in out and api == ["https://h.test/api/v1/runs/run_9"]


def test_include_io_trims_to_2kb_and_widens_fences(api, capsys):
    assert main(["report", "run_9", "--key", KEY, "--include-io"]) == 0
    out = capsys.readouterr().out
    assert "x" * 2048 + "… (trimmed)" in out and "x" * 2049 not in out
    assert "````\nhas ``` fence\n````" in out


def test_succeeded_run_says_it_did_not_fail(monkeypatch, capsys):
    monkeypatch.setattr(report, "_get", lambda *a: (200, json.dumps({"run": {**RUN, "status": "succeeded"}})))
    assert main(["report", "run_9", "--key", KEY]) == 0
    assert "This run did not fail." in capsys.readouterr().out


@pytest.mark.parametrize("status,message", [(404, "Run run_9 was not found"), (401, "rejected this API key"), (500, "HTTP 500")])
def test_http_errors_exit_1_with_a_plain_message(monkeypatch, capsys, status, message):
    monkeypatch.setattr(report, "_get", lambda *a: (status, "{}"))
    assert main(["report", "run_9", "--key", KEY]) == 1
    assert message in capsys.readouterr().err
