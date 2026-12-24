import json
from urllib.error import URLError

import pytest

from uncoil import guard_simulate
from uncoil.__main__ import main

KEY = "uncoil_sk_live_xxxxxxxxxxxx"


def run(run_id, cost, steps):
    return {"runId": run_id, "name": "support-agent", "status": "succeeded", "startedAt": "2026-12-04T10:00:00.000Z",
            "durationMs": 1000, "spanCount": steps, "totalCostUsd": cost, "totalTokens": 100, "firstError": None}


def test_counts_runs_over_the_cost_cap_and_sums_spend_after_the_cap():
    result = guard_simulate.simulate_guard([run("a", 10, 10), run("b", 1, 5), run("c", 4, 8)], max_cost_usd=2)
    assert (result["runs"], result["stopped"]) == (3, 2)
    assert result["avoidedUsd"] == pytest.approx(10)
    assert [stop["runId"] for stop in result["costliest"]] == ["a", "c"]


def test_stops_at_the_first_limit_and_keeps_three_costliest():
    result = guard_simulate.simulate_guard([run("a", 10, 100), run("b", 8, 100), run("c", 6, 100), run("d", 4, 100)], max_cost_usd=9, max_steps=50)
    assert result["stopped"] == 4 and len(result["costliest"]) == 3
    assert result["costliest"][0] == {"runId": "a", "name": "support-agent", "costUsd": 10, "steps": 100, "avoidedUsd": 5, "reason": "step limit"}


def test_nothing_to_stop_wording():
    assert guard_simulate.format_simulation(guard_simulate.simulate_guard([run("a", 1, 3)], 5, 10)) == "Would have stopped 0 of 1 runs, estimated spend avoided $0.00."


def test_reads_pages_up_to_the_requested_count(monkeypatch):
    pages = [{"runs": [run("a", 5, 1), run("b", 5, 1)], "next_cursor": "c1"}, {"runs": [run("c", 5, 1), run("d", 5, 1)], "next_cursor": "c2"}]
    urls = []

    def fake_get(url, key, timeout):
        urls.append(url)
        return 200, json.dumps(pages[len(urls) - 1])

    monkeypatch.setattr(guard_simulate, "_get", fake_get)
    result = guard_simulate.run_guard_simulate(max_cost_usd=1, last=3, api_key=KEY, host="https://example.test")
    assert result["runs"] == 3 and len(urls) == 2 and "cursor=c1" in urls[1]


def test_asks_for_a_rule_and_surfaces_a_rejected_key(monkeypatch):
    with pytest.raises(RuntimeError, match="Give at least one rule"):
        guard_simulate.run_guard_simulate(api_key=KEY)
    monkeypatch.setattr(guard_simulate, "_get", lambda *a: (401, json.dumps({"error": "Invalid API key"})))
    with pytest.raises(RuntimeError, match="Invalid API key"):
        guard_simulate.run_guard_simulate(max_steps=5, api_key=KEY)


def test_reports_an_unreachable_host(monkeypatch):
    def fail(*args):
        raise URLError("connection refused")

    monkeypatch.setattr(guard_simulate, "_get", fail)
    with pytest.raises(RuntimeError, match="Could not reach https://example.test"):
        guard_simulate.run_guard_simulate(max_steps=5, api_key=KEY, host="https://example.test")


def test_cli_routes_guard_simulate_and_prints_the_summary(monkeypatch, capsys):
    monkeypatch.setattr(guard_simulate, "_get", lambda *a: (200, json.dumps({"runs": [run("a", 10, 10)], "next_cursor": None})))
    assert main(["guard", "simulate", "--max-cost", "2", "--key", KEY, "--host", "https://example.test"]) == 0
    assert capsys.readouterr().out.startswith("Would have stopped 1 of 1 runs, estimated spend avoided $8.00.")
    assert main(["guard"]) == 2
