import json

import pytest

from uncoil import runs
from uncoil.__main__ import main

KEY = "uncoil_sk_live_xxxxxxxxxxxx"
RUNS = [
    {"runId": "run_2", "name": "checkout", "status": "failed", "startedAt": "2026-12-07T06:10:44.000Z", "durationMs": 2400, "totalCostUsd": 0.0123, "firstError": "Tool   timed out\nafter 30s " + "x" * 200},
    {"runId": "run_1", "name": "search", "status": "succeeded", "startedAt": "2026-12-07T05:00:01.000Z", "durationMs": 450, "totalCostUsd": 0.0004, "firstError": None},
]


@pytest.fixture
def api(monkeypatch):
    seen = []

    def fake_get(url, key, timeout):
        seen.append((url, key))
        return 200, json.dumps({"runs": RUNS})

    monkeypatch.setattr(runs, "_get", fake_get)
    monkeypatch.delenv("UNCOIL_HOST", raising=False)
    monkeypatch.delenv("UNCOIL_REGION", raising=False)
    return seen


def test_parse_since_accepts_only_the_api_window():
    assert [runs.parse_since(v) for v in ("30m", "24h", "7d", "8d", "0m", "soon")] == [30, 1440, 10080, None, None, None]


def test_lists_runs_and_trims_the_first_error(api, capsys):
    assert main(["runs", "--key", KEY, "--failed", "--since", "7d", "--limit", "5"]) == 0
    out = capsys.readouterr().out.splitlines()
    assert out[0] == "2026-12-07 06:10  FAILED     2.4s  $0.0123  run_2  checkout"
    assert out[1].startswith("  Tool timed out after 30s x") and out[1].endswith("…") and len(out[1]) == 102
    assert out[2] == "2026-12-07 05:00  ok        450ms  $0.0004  run_1  search"
    url, key = api[0]
    assert url.endswith("/api/v1/runs?limit=5&sinceMinutes=10080&status=failed") and key == KEY


def test_json_flag_prints_the_array(api, capsys):
    assert main(["runs", "--key", KEY, "--json"]) == 0
    assert json.loads(capsys.readouterr().out) == RUNS
    assert "status=any" in api[0][0] and "sinceMinutes=1440" in api[0][0]


@pytest.mark.parametrize("args,message", [(["--since", "9d"], "--since must look like"), (["--limit", "21"], "--limit must be")])
def test_bad_window_or_limit_exits_1(api, capsys, args, message):
    assert main(["runs", "--key", KEY, *args]) == 1
    assert message in capsys.readouterr().err and api == []


def test_rejected_key_shows_the_server_message(monkeypatch, capsys):
    monkeypatch.setattr(runs, "_get", lambda *a: (401, json.dumps({"error": "Invalid API key."})))
    assert main(["runs", "--key", KEY]) == 1
    assert capsys.readouterr().err.strip() == "Invalid API key."


def test_empty_window_says_so(monkeypatch, capsys):
    monkeypatch.setattr(runs, "_get", lambda *a: (200, '{"runs": []}'))
    assert main(["runs", "--key", KEY]) == 0
    assert capsys.readouterr().out.strip() == "No runs in this window."
